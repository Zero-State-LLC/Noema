-- Durable command outcomes share the canonical event/head transaction.
-- A legacy settlement receipt gains a fingerprint only on a new commit.
--
-- Operator contract (docs/COMMAND-RECEIPT-ROLLOUT.md, "Apply the migration"):
-- * Apply only with live mutations fenced. ADD COLUMN takes ACCESS EXCLUSIVE on
--   noema_canonical_settlements, and replays of pre-migration settlements raise
--   SETTLEMENT_CONFLICT once the wrapper below is installed.
-- * The timeouts below bound how long this file can queue behind an in-flight
--   settlement and then block every later reader and writer of that table. On
--   timeout the statement fails and the migration transaction rolls back as a
--   whole, so the same file can be retried after the fence is confirmed. A hand
--   run must wrap the file in BEGIN/COMMIT for the same guarantee. The file is
--   deliberately not idempotent (no IF NOT EXISTS): a partial schema must fail.
-- * Ordering: after this file, noema_commit_canonical_settlement(12 args) is the
--   receipt wrapper and the reducer-independent body lives in
--   noema_commit_canonical_settlement_internal. A later CREATE OR REPLACE of the
--   12-argument function (including an older-timestamp file applied out of order
--   with `db push --include-all`) silently drops the wrapper. Any such change
--   must target _internal or reinstall this wrapper.
--   tests/test_command_receipt_migration_order.py enforces this in CI.
SET lock_timeout = '2s';
SET statement_timeout = '60s';

ALTER TABLE public.noema_canonical_settlements ADD COLUMN request_fingerprint BYTEA;

CREATE TABLE public.noema_command_settlements (
  world_id TEXT NOT NULL CHECK (world_id <> ''),
  actor_id TEXT NOT NULL CHECK (actor_id <> ''),
  idempotency_key TEXT NOT NULL CHECK (idempotency_key <> ''),
  -- Fixed-width index supports keys without a btree tuple-size limit.
  command_identity BYTEA PRIMARY KEY CHECK (octet_length(command_identity) = 32),
  intent_digest TEXT NOT NULL CHECK (intent_digest ~ '^sha256:[0-9a-f]{64}$'),
  settlement_id TEXT NOT NULL UNIQUE REFERENCES public.noema_canonical_settlements(settlement_id),
  outcome JSONB NOT NULL CHECK (jsonb_typeof(outcome) = 'object' AND (outcome->'ok' IS NOT DISTINCT FROM 'true'::JSONB))
);

ALTER TABLE public.noema_command_settlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.noema_command_settlements FROM PUBLIC, anon, authenticated, service_role;

-- Preserve the existing reducer-independent validations in an owner-only function.
ALTER FUNCTION public.noema_commit_canonical_settlement(TEXT,TEXT,BIGINT,TEXT,TEXT,TEXT,TEXT,JSONB,TEXT,TEXT,JSONB,BOOLEAN)
  RENAME TO noema_commit_canonical_settlement_internal;
REVOKE ALL ON FUNCTION public.noema_commit_canonical_settlement_internal(TEXT,TEXT,BIGINT,TEXT,TEXT,TEXT,TEXT,JSONB,TEXT,TEXT,JSONB,BOOLEAN)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.noema_commit_canonical_settlement(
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
    IF v_receipt.world_id <> p_world_id OR v_receipt.request_fingerprint IS DISTINCT FROM v_fingerprint THEN
      RAISE EXCEPTION 'SETTLEMENT_CONFLICT';
    END IF;
    RETURN jsonb_build_object(
      'ok', true, 'idempotent', true, 'revision', v_receipt.revision, 'sequence', v_receipt.sequence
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

CREATE FUNCTION public.noema_get_command_settlement(
  p_world_id TEXT,
  p_actor_id TEXT,
  p_idempotency_key TEXT,
  p_intent_digest TEXT
) RETURNS JSONB
LANGUAGE plpgsql STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_command public.noema_command_settlements%ROWTYPE;
  v_reply JSONB;
BEGIN
  IF NULLIF(p_world_id, '') IS NULL OR NULLIF(p_actor_id, '') IS NULL OR NULLIF(p_idempotency_key, '') IS NULL
      OR p_intent_digest IS NULL OR p_intent_digest !~ '^sha256:[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'INVALID_COMMAND_RECEIPT';
  END IF;

  SELECT * INTO v_command FROM public.noema_command_settlements
    WHERE command_identity = sha256(convert_to(jsonb_build_array(p_world_id, p_actor_id, p_idempotency_key)::TEXT, 'UTF8'));
  IF NOT FOUND THEN RETURN 'null'::JSONB; END IF;
  IF v_command.world_id <> p_world_id OR v_command.actor_id <> p_actor_id
      OR v_command.idempotency_key <> p_idempotency_key OR v_command.intent_digest <> p_intent_digest THEN
    RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
  END IF;

  SELECT jsonb_build_object(
    'ok', true, 'idempotent', true, 'revision', revision, 'sequence', sequence, 'outcome', v_command.outcome
  ) INTO STRICT v_reply FROM public.noema_canonical_settlements WHERE settlement_id = v_command.settlement_id;
  RETURN v_reply;
END;
$$;

CREATE FUNCTION public.noema_commit_command_settlement(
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
  p_allow_bootstrap BOOLEAN DEFAULT false
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_ack JSONB;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_world_id, 713249));
  v_ack := public.noema_get_command_settlement(p_world_id, p_actor_id, p_idempotency_key, p_intent_digest);
  IF v_ack <> 'null'::JSONB THEN RETURN v_ack; END IF;

  IF jsonb_typeof(p_outcome) IS DISTINCT FROM 'object'
      OR p_outcome->'ok' IS DISTINCT FROM 'true'::JSONB THEN
    RAISE EXCEPTION 'INVALID_COMMAND_OUTCOME';
  END IF;

  v_ack := public.noema_commit_canonical_settlement(
    p_settlement_id, p_world_id, p_expected_revision, p_writer_generation, p_genesis_id,
    p_status, p_settlement_health, p_state_json, p_canonical_state_json, p_state_digest, p_events,
    p_allow_bootstrap
  );
  IF v_ack->'idempotent' IS DISTINCT FROM 'false'::JSONB THEN
    -- An old writer may already have settled this event slot. It has no
    -- trusted command result to attach to the new key.
    RAISE EXCEPTION 'SETTLEMENT_CONFLICT';
  END IF;

  INSERT INTO public.noema_command_settlements(
    world_id, actor_id, idempotency_key, command_identity, intent_digest, settlement_id, outcome
  ) VALUES (
    p_world_id, p_actor_id, p_idempotency_key,
    sha256(convert_to(jsonb_build_array(p_world_id, p_actor_id, p_idempotency_key)::TEXT, 'UTF8')),
    p_intent_digest, p_settlement_id, p_outcome
  );
  -- The caller already holds the outcome it supplied. Replay returns the stored copy.
  RETURN v_ack;
END;
$$;

REVOKE ALL ON FUNCTION public.noema_get_command_settlement(TEXT,TEXT,TEXT,TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.noema_commit_command_settlement(TEXT,TEXT,BIGINT,TEXT,TEXT,TEXT,TEXT,JSONB,TEXT,TEXT,JSONB,TEXT,TEXT,TEXT,JSONB,BOOLEAN)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.noema_get_command_settlement(TEXT,TEXT,TEXT,TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.noema_commit_command_settlement(TEXT,TEXT,BIGINT,TEXT,TEXT,TEXT,TEXT,JSONB,TEXT,TEXT,JSONB,TEXT,TEXT,TEXT,JSONB,BOOLEAN)
  TO service_role;

RESET statement_timeout;
RESET lock_timeout;
