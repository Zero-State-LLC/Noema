-- Noema #999 review F1/F2: same-world settlement replays hand off to #989.
--
-- 20261130030000 answered every found settlement whose request fingerprint
-- differed (including NULL, pre-migration rows) with SETTLEMENT_CONFLICT before
-- the #989 body ran. The Worker maps that code to INCIDENT, so a lost race that
-- #989 resynced, and an exact replay of a pre-migration settlement, blocked the
-- world. SETTLEMENT_CONFLICT is now reserved for a settlement ID owned by
-- another world. Everything else is the reinstalled 20261130030000 wrapper.
--
-- Separate file on purpose: 20261130030000 is unreleased, but a new file keeps
-- the reviewed text of that one stable. tests/test_command_receipt_migration_order.py
-- accepts this file because it delegates to *_internal.
SET lock_timeout = '2s';
SET statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.noema_commit_canonical_settlement(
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
  p_allow_bootstrap BOOLEAN DEFAULT false
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_receipt public.noema_canonical_settlements%ROWTYPE;
  v_ack JSONB;
  v_fingerprint BYTEA;
BEGIN
  IF NULLIF(p_world_id, '') IS NULL OR NULLIF(p_settlement_id, '') IS NULL
      OR NULLIF(p_writer_generation, '') IS NULL OR p_expected_revision IS NULL
      OR p_expected_revision < 0 OR p_allow_bootstrap IS NULL
      OR p_state_digest IS NULL OR p_canonical_state_json IS NULL
      OR p_state_json IS NULL OR p_state_json IS DISTINCT FROM p_canonical_state_json::JSONB THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT';
  END IF;

  v_fingerprint := sha256(convert_to(jsonb_build_array(
    p_world_id, p_expected_revision, p_writer_generation, p_genesis_id, p_status,
    p_settlement_health, p_state_json, p_canonical_state_json, p_state_digest,
    p_events, p_allow_bootstrap
  )::TEXT, 'UTF8'));

  -- This also serializes first-head creation, where there is no row to lock yet.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_world_id, 713249));
  SELECT * INTO v_receipt FROM public.noema_canonical_settlements
    WHERE settlement_id = p_settlement_id;
  IF FOUND THEN
    -- A global settlement ID reused by another world is never this world's receipt.
    IF v_receipt.world_id <> p_world_id THEN
      RAISE EXCEPTION 'SETTLEMENT_CONFLICT';
    END IF;
    IF v_receipt.request_fingerprint IS NOT NULL AND v_receipt.request_fingerprint = v_fingerprint THEN
      RETURN jsonb_build_object(
        'ok', true, 'idempotent', true, 'revision', v_receipt.revision, 'sequence', v_receipt.sequence
      );
    END IF;
    -- Same world, different or unrecorded request: a lost settlement race or a
    -- pre-migration replay. The #989 body decides, so a rival candidate keeps
    -- DUPLICATE_EVENT_CONFLICT (the Worker resyncs and stays ACTIVE) and an exact
    -- legacy replay stays idempotent. It cannot insert: the row already exists
    -- under the same per-ID lock.
    RETURN public.noema_commit_canonical_settlement_internal(
      p_settlement_id, p_world_id, p_expected_revision, p_writer_generation, p_genesis_id,
      p_status, p_settlement_health, p_state_json, p_canonical_state_json, p_state_digest, p_events,
      p_allow_bootstrap
    );
  END IF;

  v_ack := public.noema_commit_canonical_settlement_internal(
    p_settlement_id, p_world_id, p_expected_revision, p_writer_generation, p_genesis_id,
    p_status, p_settlement_health, p_state_json, p_canonical_state_json, p_state_digest, p_events,
    p_allow_bootstrap
  );

  -- A different-world or adoption transaction can use the same global ID.
  IF v_ack->'idempotent' IS DISTINCT FROM 'false'::JSONB THEN
    RAISE EXCEPTION 'SETTLEMENT_CONFLICT';
  END IF;
  -- The original RPC checks event ownership before INSERT. Re-read after its
  -- ON CONFLICT statement so a concurrent global event-ID collision rolls back.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_events) AS candidate(event)
    LEFT JOIN public.noema_settled_events AS persisted ON persisted.event_id = candidate.event->>'event_id'
    WHERE persisted.world_id IS DISTINCT FROM p_world_id
       OR persisted.settlement_id IS DISTINCT FROM p_settlement_id
       OR persisted.sequence IS DISTINCT FROM (candidate.event->>'sequence')::INTEGER
       OR persisted.canonical_digest IS DISTINCT FROM candidate.event->>'digest'
  ) THEN
    RAISE EXCEPTION 'DUPLICATE_EVENT_CONFLICT';
  END IF;
  UPDATE public.noema_canonical_settlements SET request_fingerprint = v_fingerprint
    WHERE settlement_id = p_settlement_id;
  RETURN v_ack;
END;
$$;

REVOKE ALL ON FUNCTION public.noema_commit_canonical_settlement(TEXT,TEXT,BIGINT,TEXT,TEXT,TEXT,TEXT,JSONB,TEXT,TEXT,JSONB,BOOLEAN)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.noema_commit_canonical_settlement(TEXT,TEXT,BIGINT,TEXT,TEXT,TEXT,TEXT,JSONB,TEXT,TEXT,JSONB,BOOLEAN)
  TO service_role;

RESET statement_timeout;
RESET lock_timeout;
