-- Wave 3 follow-up (#1037): migration hygiene and canonical peer-receipt replay binding.
-- Forward-only and idempotent (DROP INDEX IF EXISTS / ADD COLUMN IF NOT EXISTS /
-- CREATE OR REPLACE FUNCTION). Earlier migrations (20261202010000, 20261202020000)
-- are left untouched, and the 12-argument public.noema_commit_canonical_settlement
-- receipt wrapper is preserved intact (tests/test_command_receipt_migration_order.py).
--
-- Trust assumption for co-resolved tempo peer receipts:
--   The authenticated Cloudflare Worker Durable Object (NoemaWorldDO) is the sole
--   authority computing co-resolved peer receipts and invoking
--   public.noema_commit_command_settlement under the PostgreSQL service_role
--   credential. SQL verifies structural validity, atomic command_identity conflict
--   protection, and canonical peer_receipts_digest / request_binding_digest equality
--   on replay so retrying a settled command with a different peer set is rejected as
--   IDEMPOTENCY_CONFLICT rather than accepted as an idempotent replay.
--
-- Rollback limitations are documented in docs/SETTLEMENT-MIGRATION-ROLLBACK.md.
SET lock_timeout = '2s';
SET statement_timeout = '60s';

-- 1. Drop redundant B-tree indexes that duplicate existing UNIQUE / PRIMARY KEY constraints:
--    * public.noema_canonical_settlements already has UNIQUE (world_id, revision) from 20260813233000.
--    * public.noema_world_checkpoints already has PRIMARY KEY (world_id, revision) from 20261202010000,
--      which PostgreSQL scans backward for ORDER BY revision DESC.
DROP INDEX IF EXISTS public.noema_canonical_settlements_world_rev_idx;
DROP INDEX IF EXISTS public.noema_world_checkpoints_world_rev_desc_idx;

-- 2. Store the canonical co-resolved peer receipts digest on canonical settlements
--    and fold it into request_binding_digest. Nullable for pre-migration rows.
ALTER TABLE public.noema_canonical_settlements
  ADD COLUMN IF NOT EXISTS peer_receipts_digest TEXT;

-- 3. Canonical peer-receipt binding digest matching Worker peerReceiptsBindingDigest():
--    sorts UTF-8 hex tuples (actor_id, idempotency_key, intent_digest) under COLLATE "C",
--    joins with ',', and returns 'sha256:' || hex(sha256(joined)).
CREATE OR REPLACE FUNCTION public.noema_peer_receipts_binding_digest(
  p_peer_receipts JSONB
) RETURNS TEXT
LANGUAGE plpgsql STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_peer JSONB;
  v_joined TEXT;
BEGIN
  IF p_peer_receipts IS NOT NULL AND jsonb_typeof(p_peer_receipts) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_COMMAND_RECEIPT';
  END IF;

  FOR v_peer IN SELECT value FROM jsonb_array_elements(COALESCE(p_peer_receipts, '[]'::JSONB)) LOOP
    IF jsonb_typeof(v_peer) <> 'object' THEN
      RAISE EXCEPTION 'INVALID_COMMAND_RECEIPT';
    END IF;
    IF NULLIF(v_peer->>'actor_id', '') IS NULL
        OR NULLIF(v_peer->>'idempotency_key', '') IS NULL
        OR (v_peer->>'intent_digest') IS NULL
        OR (v_peer->>'intent_digest') !~ '^sha256:[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'INVALID_COMMAND_RECEIPT';
    END IF;
  END LOOP;

  SELECT COALESCE(
    string_agg(
      encode(convert_to(v.elem->>'actor_id', 'UTF8'), 'hex') || ':' ||
      encode(convert_to(v.elem->>'idempotency_key', 'UTF8'), 'hex') || ':' ||
      (v.elem->>'intent_digest'),
      ',' ORDER BY
        (encode(convert_to(v.elem->>'actor_id', 'UTF8'), 'hex') || ':' ||
         encode(convert_to(v.elem->>'idempotency_key', 'UTF8'), 'hex') || ':' ||
         (v.elem->>'intent_digest')) COLLATE "C" ASC
    ),
    ''
  ) INTO v_joined
  FROM jsonb_array_elements(COALESCE(p_peer_receipts, '[]'::JSONB)) AS v(elem);

  RETURN 'sha256:' || encode(sha256(convert_to(v_joined, 'UTF8')), 'hex');
END;
$$;

REVOKE ALL ON FUNCTION public.noema_peer_receipts_binding_digest(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.noema_peer_receipts_binding_digest(JSONB) TO service_role;

-- 4. Update public.noema_commit_command_settlement in place (exact 20-arg signature and
--    exact v_ack JSONB return keys preserved) to bind canonicalized p_peer_receipts into
--    request_binding_digest / peer_receipts_digest and reject mismatched peer sets on replay.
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
  v_peer_binding TEXT;
  v_existing_settlement_id TEXT;
  v_stored_peer_binding TEXT;
  v_derived_joined TEXT;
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

  v_peer_binding := public.noema_peer_receipts_binding_digest(p_peer_receipts);

  v_is_checkpoint := COALESCE(p_is_checkpoint, p_force_checkpoint OR p_state_json IS NOT NULL);
  IF (p_force_checkpoint OR v_is_checkpoint) AND p_state_json IS NULL THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT';
  END IF;
  IF p_is_checkpoint IS FALSE AND p_state_json IS NOT NULL THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_world_id, 713249));
  v_ack := public.noema_get_command_settlement(p_world_id, p_actor_id, p_idempotency_key, p_intent_digest);
  IF v_ack <> 'null'::JSONB THEN
    -- Enforce canonical peer-receipt binding on replay: a retry with a different
    -- peer set must fail closed as IDEMPOTENCY_CONFLICT instead of replaying.
    SELECT c.settlement_id, s.peer_receipts_digest
      INTO v_existing_settlement_id, v_stored_peer_binding
      FROM public.noema_command_settlements c
      JOIN public.noema_canonical_settlements s ON s.settlement_id = c.settlement_id
      WHERE c.command_identity = sha256(convert_to(jsonb_build_array(p_world_id, p_actor_id, p_idempotency_key)::TEXT, 'UTF8'));

    IF v_stored_peer_binding IS NULL THEN
      SELECT COALESCE(
        string_agg(
          encode(convert_to(peer.actor_id, 'UTF8'), 'hex') || ':' ||
          encode(convert_to(peer.idempotency_key, 'UTF8'), 'hex') || ':' ||
          peer.intent_digest,
          ',' ORDER BY
            (encode(convert_to(peer.actor_id, 'UTF8'), 'hex') || ':' ||
             encode(convert_to(peer.idempotency_key, 'UTF8'), 'hex') || ':' ||
             peer.intent_digest) COLLATE "C" ASC
        ),
        ''
      ) INTO v_derived_joined
      FROM public.noema_command_settlements peer
      WHERE peer.settlement_id = v_existing_settlement_id
        AND NOT (peer.actor_id = p_actor_id AND peer.idempotency_key = p_idempotency_key);
      v_stored_peer_binding := 'sha256:' || encode(sha256(convert_to(v_derived_joined, 'UTF8')), 'hex');
    END IF;

    IF v_stored_peer_binding IS DISTINCT FROM v_peer_binding THEN
      RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
    END IF;
    RETURN v_ack;
  END IF;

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
  -- Retained checkpoint rows are written only for explicit periodic checkpoints
  -- (p_is_checkpoint = true) and bounded to the newest 3 per world.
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
        delta_patch = p_delta_patch,
        peer_receipts_digest = v_peer_binding,
        request_binding_digest = encode(
          sha256(convert_to(COALESCE(request_binding_digest, '') || '|' || v_peer_binding, 'UTF8')),
          'hex'
        )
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

RESET statement_timeout;
RESET lock_timeout;
