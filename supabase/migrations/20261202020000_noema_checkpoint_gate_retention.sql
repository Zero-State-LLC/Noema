-- Follow-up to 20261202010000_noema_delta_checkpoint_settlement (#1033).
-- Forward-only and idempotent (CREATE OR REPLACE / IF EXISTS); the earlier
-- migration is left unchanged.
--
-- 1. Retained checkpoint rows are written only for explicit periodic
--    checkpoints (p_is_checkpoint = true). The default full-snapshot path
--    (checkpoint interval unset or 1) no longer copies the full world state
--    into noema_world_checkpoints on every command.
-- 2. Bounded retention: at most 3 checkpoint rows are kept per world. Older
--    rows are redundant snapshots; the world head and the settlement ledger
--    remain the source of truth.
-- 3. noema_get_checkpoint_and_deltas never returns a base snapshot with a
--    silently missing delta range. It uses the newest available full snapshot
--    (retained checkpoint row or the head snapshot at head.checkpoint_revision),
--    returns every delta after it, and raises CHECKPOINT_UNAVAILABLE or
--    CHECKPOINT_DELTA_GAP instead of returning incomplete state.
SET lock_timeout = '2s';
SET statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.noema_prune_world_checkpoints(
  p_world_id TEXT,
  p_keep INTEGER DEFAULT 3
) RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_deleted INTEGER;
BEGIN
  IF NULLIF(p_world_id, '') IS NULL OR p_keep IS NULL OR p_keep < 1 THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT';
  END IF;
  DELETE FROM public.noema_world_checkpoints c
    WHERE c.world_id = p_world_id
      AND c.revision < (
        SELECT k.revision FROM public.noema_world_checkpoints k
          WHERE k.world_id = p_world_id
          ORDER BY k.revision DESC
          OFFSET p_keep - 1 LIMIT 1
      );
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.noema_prune_world_checkpoints(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.noema_prune_world_checkpoints(TEXT, INTEGER) TO service_role;

CREATE OR REPLACE FUNCTION public.noema_commit_command_settlement(
  p_settlement_id TEXT,
  p_world_id TEXT,
  p_expected_revision BIGINT,
  p_writer_generation TEXT,
  p_genesis_id TEXT,
  p_status TEXT,
  p_settlement_health TEXT,
  p_state_json JSONB,
  p_canonical_state_json TEXT,
  p_state_digest TEXT,
  p_events JSONB,
  p_actor_id TEXT,
  p_idempotency_key TEXT,
  p_intent_digest TEXT,
  p_outcome JSONB,
  p_allow_bootstrap BOOLEAN DEFAULT false,
  p_force_checkpoint BOOLEAN DEFAULT false,
  p_is_checkpoint BOOLEAN DEFAULT NULL,
  p_delta_patch JSONB DEFAULT NULL,
  p_peer_receipts JSONB DEFAULT '[]'::JSONB
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_ack JSONB;
  v_is_checkpoint BOOLEAN;
  v_revision BIGINT;
  v_sequence INTEGER;
  v_cycle INTEGER;
  v_checkpoint_revision BIGINT;
  v_peer JSONB;
  v_peer_actor TEXT;
  v_peer_key TEXT;
  v_peer_intent TEXT;
  v_peer_outcome JSONB;
  v_peer_identity BYTEA;
  v_existing_peer public.noema_command_settlements%ROWTYPE;
BEGIN
  IF p_force_checkpoint IS NULL THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT';
  END IF;
  IF p_peer_receipts IS NOT NULL AND jsonb_typeof(p_peer_receipts) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_COMMAND_RECEIPT';
  END IF;
  IF p_delta_patch IS NOT NULL AND jsonb_typeof(p_delta_patch) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT';
  END IF;

  v_is_checkpoint := COALESCE(p_is_checkpoint, p_force_checkpoint OR p_state_json IS NOT NULL);
  IF (p_force_checkpoint OR v_is_checkpoint) AND p_state_json IS NULL THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT';
  END IF;
  IF p_is_checkpoint IS FALSE AND p_state_json IS NOT NULL THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_world_id, 713249));
  v_ack := public.noema_get_command_settlement(p_world_id, p_actor_id, p_idempotency_key, p_intent_digest);
  IF v_ack <> 'null'::JSONB THEN RETURN v_ack; END IF;

  IF jsonb_typeof(p_outcome) IS DISTINCT FROM 'object'
      OR p_outcome->'ok' IS DISTINCT FROM 'true'::JSONB THEN
    RAISE EXCEPTION 'INVALID_COMMAND_OUTCOME';
  END IF;

  v_ack := public.noema_commit_canonical_settlement(
    p_settlement_id, p_world_id, p_expected_revision, p_writer_generation, p_genesis_id,
    p_status, p_settlement_health,
    CASE WHEN v_is_checkpoint THEN p_state_json ELSE NULL END,
    CASE WHEN v_is_checkpoint THEN p_canonical_state_json ELSE NULL END,
    p_state_digest, p_events, p_allow_bootstrap
  );
  IF v_ack->'idempotent' IS DISTINCT FROM 'false'::JSONB THEN
    RAISE EXCEPTION 'SETTLEMENT_CONFLICT';
  END IF;

  v_revision := (v_ack->>'revision')::BIGINT;
  v_sequence := (v_ack->>'sequence')::INTEGER;
  v_cycle := (p_events->-1->>'cycle')::INTEGER;

  SELECT checkpoint_revision INTO v_checkpoint_revision
    FROM public.noema_world_heads
    WHERE world_id = p_world_id;
  IF v_is_checkpoint THEN
    v_checkpoint_revision := v_revision;
  END IF;
  -- Retained checkpoint rows are written only for explicit periodic
  -- checkpoints (p_is_checkpoint = true, sent by the Worker only when the
  -- checkpoint interval is above 1). The default full-snapshot path keeps its
  -- state on noema_world_heads and writes no extra copy.
  IF p_is_checkpoint IS TRUE THEN
    INSERT INTO public.noema_world_checkpoints(
      world_id, revision, sequence, cycle, settlement_id, state_digest, state_json
    ) VALUES (
      p_world_id, v_revision, v_sequence, v_cycle, p_settlement_id, p_state_digest, p_state_json
    )
    ON CONFLICT (world_id, revision) DO NOTHING;
    PERFORM public.noema_prune_world_checkpoints(p_world_id, 3);
  END IF;

  UPDATE public.noema_canonical_settlements
    SET is_checkpoint = v_is_checkpoint,
        checkpoint_revision = v_checkpoint_revision,
        delta_patch = p_delta_patch
    WHERE settlement_id = p_settlement_id;

  INSERT INTO public.noema_command_settlements(
    world_id, actor_id, idempotency_key, command_identity, intent_digest, settlement_id, outcome
  ) VALUES (
    p_world_id, p_actor_id, p_idempotency_key,
    sha256(convert_to(jsonb_build_array(p_world_id, p_actor_id, p_idempotency_key)::TEXT, 'UTF8')),
    p_intent_digest, p_settlement_id, p_outcome
  );

  -- S12: Insert durable receipts for every co-resolved tempo peer atomically.
  FOR v_peer IN SELECT value FROM jsonb_array_elements(COALESCE(p_peer_receipts, '[]'::JSONB)) LOOP
    IF jsonb_typeof(v_peer) <> 'object' THEN
      RAISE EXCEPTION 'INVALID_COMMAND_RECEIPT';
    END IF;
    v_peer_actor := v_peer->>'actor_id';
    v_peer_key := v_peer->>'idempotency_key';
    v_peer_intent := v_peer->>'intent_digest';
    v_peer_outcome := v_peer->'outcome';
    IF NULLIF(v_peer_actor, '') IS NULL OR NULLIF(v_peer_key, '') IS NULL
        OR v_peer_intent IS NULL OR v_peer_intent !~ '^sha256:[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'INVALID_COMMAND_RECEIPT';
    END IF;
    IF jsonb_typeof(v_peer_outcome) IS DISTINCT FROM 'object'
        OR v_peer_outcome->'ok' IS DISTINCT FROM 'true'::JSONB THEN
      RAISE EXCEPTION 'INVALID_COMMAND_OUTCOME';
    END IF;
    v_peer_identity := sha256(convert_to(jsonb_build_array(p_world_id, v_peer_actor, v_peer_key)::TEXT, 'UTF8'));
    SELECT * INTO v_existing_peer FROM public.noema_command_settlements
      WHERE command_identity = v_peer_identity;
    IF FOUND THEN
      IF v_existing_peer.world_id <> p_world_id
          OR v_existing_peer.actor_id <> v_peer_actor
          OR v_existing_peer.idempotency_key <> v_peer_key
          OR v_existing_peer.intent_digest <> v_peer_intent THEN
        RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
      END IF;
    ELSE
      INSERT INTO public.noema_command_settlements(
        world_id, actor_id, idempotency_key, command_identity, intent_digest, settlement_id, outcome
      ) VALUES (
        p_world_id, v_peer_actor, v_peer_key, v_peer_identity,
        v_peer_intent, p_settlement_id, v_peer_outcome
      )
      ON CONFLICT (command_identity) DO NOTHING;
    END IF;
  END LOOP;

  RETURN v_ack;
END;
$$;

REVOKE ALL ON FUNCTION public.noema_commit_command_settlement(
  TEXT,TEXT,BIGINT,TEXT,TEXT,TEXT,TEXT,JSONB,TEXT,TEXT,JSONB,TEXT,TEXT,TEXT,JSONB,BOOLEAN,BOOLEAN,BOOLEAN,JSONB,JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.noema_commit_command_settlement(
  TEXT,TEXT,BIGINT,TEXT,TEXT,TEXT,TEXT,JSONB,TEXT,TEXT,JSONB,TEXT,TEXT,TEXT,JSONB,BOOLEAN,BOOLEAN,BOOLEAN,JSONB,JSONB
) TO service_role;

CREATE OR REPLACE FUNCTION public.noema_get_checkpoint_and_deltas(
  p_world_id TEXT
) RETURNS JSONB
LANGUAGE plpgsql STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_head public.noema_world_heads%ROWTYPE;
  v_cp public.noema_world_checkpoints%ROWTYPE;
  v_has_cp BOOLEAN;
  v_base_revision BIGINT;
  v_base_state JSONB;
  v_base_digest TEXT;
  v_source TEXT;
  v_deltas JSONB;
  v_delta_count BIGINT;
  v_missing_patch BOOLEAN;
BEGIN
  IF NULLIF(p_world_id, '') IS NULL THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT';
  END IF;
  SELECT * INTO v_head FROM public.noema_world_heads WHERE world_id = p_world_id;
  IF NOT FOUND THEN RETURN 'null'::JSONB; END IF;

  SELECT * INTO v_cp FROM public.noema_world_checkpoints
    WHERE world_id = p_world_id AND revision <= v_head.revision
    ORDER BY revision DESC
    LIMIT 1;
  v_has_cp := FOUND;

  IF v_has_cp AND (v_head.checkpoint_revision IS NULL OR v_cp.revision >= v_head.checkpoint_revision) THEN
    v_base_revision := v_cp.revision;
    v_base_state := v_cp.state_json;
    v_base_digest := v_cp.state_digest;
    v_source := 'checkpoint';
  ELSIF v_head.checkpoint_revision IS NOT NULL AND v_head.state_json IS NOT NULL
      AND v_head.checkpoint_revision <= v_head.revision THEN
    -- Worlds without a retained checkpoint row (including every world that
    -- predates the checkpoint table) use the head snapshot, which holds the
    -- full state as of head.checkpoint_revision.
    v_base_revision := v_head.checkpoint_revision;
    v_base_state := v_head.state_json;
    IF v_base_revision = v_head.revision THEN
      v_base_digest := v_head.state_digest;
    ELSE
      SELECT s.state_digest INTO v_base_digest FROM public.noema_canonical_settlements s
        WHERE s.world_id = p_world_id AND s.revision = v_base_revision;
    END IF;
    v_source := 'head';
  ELSE
    RAISE EXCEPTION 'CHECKPOINT_UNAVAILABLE';
  END IF;

  SELECT COALESCE(jsonb_agg(
           jsonb_build_object(
             'revision', revision,
             'sequence', sequence,
             'settlement_id', settlement_id,
             'state_digest', state_digest,
             'delta_patch', delta_patch
           ) ORDER BY revision ASC
         ), '[]'::JSONB),
         count(*),
         COALESCE(bool_or(delta_patch IS NULL), false)
    INTO v_deltas, v_delta_count, v_missing_patch
    FROM public.noema_canonical_settlements
    WHERE world_id = p_world_id
      AND revision > v_base_revision
      AND revision <= v_head.revision;

  IF v_delta_count <> v_head.revision - v_base_revision OR v_missing_patch THEN
    RAISE EXCEPTION 'CHECKPOINT_DELTA_GAP';
  END IF;

  RETURN jsonb_build_object(
    'world_id', v_head.world_id,
    'head_revision', v_head.revision,
    'head_sequence', v_head.sequence,
    'head_cycle', v_head.cycle,
    'head_state_digest', v_head.state_digest,
    'checkpoint_source', v_source,
    'checkpoint_revision', v_base_revision,
    'checkpoint_state_digest', v_base_digest,
    'checkpoint_state_json', v_base_state,
    'deltas', v_deltas
  );
END;
$$;

REVOKE ALL ON FUNCTION public.noema_get_checkpoint_and_deltas(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.noema_get_checkpoint_and_deltas(TEXT) TO service_role;

-- One-time bounded retention for checkpoint rows already written by the
-- default path: keep the newest 3 per world.
DELETE FROM public.noema_world_checkpoints c
  USING (
    SELECT world_id, revision,
           row_number() OVER (PARTITION BY world_id ORDER BY revision DESC) AS rn
      FROM public.noema_world_checkpoints
  ) ranked
  WHERE c.world_id = ranked.world_id
    AND c.revision = ranked.revision
    AND ranked.rn > 3;

RESET statement_timeout;
RESET lock_timeout;
