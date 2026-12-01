-- Slice 0 Settlement Payload Optimization:
-- 1) Eliminate redundant dual full-world serialization on RPC commits by allowing
--    p_canonical_state_json = NULL when the DO already verifies state_digest.
--    When p_canonical_state_json IS NOT NULL, full legacy equality & SHA-256
--    validation still executes verbatim.
-- 2) Support checkpoint-interval commits where p_state_json = NULL preserves
--    the prior checkpointed state_json in noema_world_heads (except initial
--    bootstrap or p_force_checkpoint = true, which require p_state_json IS NOT NULL).
-- 3) Preserve noema_commit_canonical_settlement_internal (12 args, owner-only)
--    and delegate from noema_commit_canonical_settlement to satisfy
--    tests/test_command_receipt_migration_order.py.
SET lock_timeout = '2s';
SET statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.noema_commit_canonical_settlement_internal(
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
SET search_path = public, pg_temp
AS $$
DECLARE
  v_binding TEXT;
  v_stored_events JSONB;
  v_requested_events JSONB;
  v_head_found BOOLEAN;
  v_head public.noema_world_heads%ROWTYPE;
  v_effective_state_json JSONB;
  v_event JSONB;
  v_index INTEGER := 0;
  v_last_sequence INTEGER;
  v_last_event_id TEXT;
  v_last_digest TEXT;
  v_expected_previous TEXT;
  v_existing public.noema_canonical_settlements%ROWTYPE;
  v_existing_event public.noema_settled_events%ROWTYPE;
BEGIN
  IF p_settlement_id IS NULL OR p_settlement_id = '' OR p_writer_generation IS NULL OR p_writer_generation = '' THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT';
  END IF;
  IF p_canonical_state_json IS NOT NULL THEN
    IF p_state_digest <> 'sha256:' || encode(extensions.digest(convert_to(p_canonical_state_json, 'UTF8'), 'sha256'::text), 'hex') THEN
      RAISE EXCEPTION 'STATE_DIGEST_MISMATCH';
    END IF;
  ELSIF p_state_digest IS NULL OR p_state_digest !~ '^sha256:[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'STATE_DIGEST_MISMATCH';
  END IF;
  v_binding := encode(extensions.digest(convert_to(jsonb_build_object(
    'world_id', p_world_id, 'expected_revision', p_expected_revision,
    'writer_generation', p_writer_generation, 'genesis_id', p_genesis_id,
    'status', p_status, 'settlement_health', p_settlement_health,
    'state_json', p_state_json, 'canonical_state_json', p_canonical_state_json,
    'state_digest', p_state_digest, 'events', p_events)::text, 'UTF8'), 'sha256'::text), 'hex');
  -- Serialize same-ID candidates even across different worlds or bootstrap.
  -- Transaction-scoped lock is released automatically on success or refusal.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_settlement_id, 0));
  SELECT * INTO v_existing FROM public.noema_canonical_settlements WHERE settlement_id = p_settlement_id;
  IF FOUND THEN
    IF v_existing.request_binding_digest IS NOT NULL THEN
      IF v_existing.request_binding_digest IS DISTINCT FROM v_binding THEN
        RAISE EXCEPTION 'DUPLICATE_EVENT_CONFLICT';
      END IF;
    ELSE
      -- Legacy receipts predate the binding column.
      IF v_existing.world_id IS DISTINCT FROM p_world_id OR
         v_existing.writer_generation IS DISTINCT FROM p_writer_generation OR
         v_existing.revision IS DISTINCT FROM p_expected_revision + 1 OR
         v_existing.state_digest IS DISTINCT FROM p_state_digest OR
         (p_canonical_state_json IS NOT NULL AND p_state_json IS DISTINCT FROM p_canonical_state_json::jsonb) OR
         jsonb_typeof(p_events) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'DUPLICATE_EVENT_CONFLICT';
      END IF;
      SELECT jsonb_agg(jsonb_build_object(
        'event_id', event_id, 'event_type', event_type, 'sequence', sequence,
        'cycle', cycle, 'player_id', player_id, 'controller_id', controller_id,
        'session_id', session_id, 'payload', payload,
        'digest', canonical_digest, 'previous_digest', previous_digest)
        ORDER BY sequence)
      INTO v_stored_events FROM public.noema_settled_events
      WHERE settlement_id = p_settlement_id AND world_id = p_world_id;
      SELECT jsonb_agg(jsonb_build_object(
        'event_id', e->>'event_id', 'event_type', e->>'event_type',
        'sequence', (e->>'sequence')::integer, 'cycle', (e->>'cycle')::integer,
        'player_id', e->>'player_id', 'controller_id', nullif(e->>'controller_id',''),
        'session_id', nullif(e->>'session_id',''), 'payload', coalesce(e->'payload','{}'::jsonb),
        'digest', e->>'digest', 'previous_digest', nullif(e->>'previous_digest',''))
        ORDER BY ord)
      INTO v_requested_events FROM jsonb_array_elements(p_events) WITH ORDINALITY AS batch(e,ord);
      IF v_stored_events IS NULL OR v_stored_events IS DISTINCT FROM v_requested_events THEN
        RAISE EXCEPTION 'DUPLICATE_EVENT_CONFLICT';
      END IF;
    END IF;
    RETURN jsonb_build_object('ok', true, 'idempotent', true, 'revision', v_existing.revision, 'sequence', v_existing.sequence);
  END IF;
  SELECT * INTO v_head FROM public.noema_world_heads WHERE world_id = p_world_id FOR UPDATE;
  v_head_found := FOUND;
  IF NOT v_head_found THEN
    IF NOT p_allow_bootstrap THEN RAISE EXCEPTION 'MISSING_CANONICAL_HEAD'; END IF;
    IF p_expected_revision <> 0 THEN RAISE EXCEPTION 'STALE_HEAD'; END IF;
    IF p_state_json IS NULL THEN RAISE EXCEPTION 'INVALID_SETTLEMENT'; END IF;
    v_effective_state_json := p_state_json;
    v_expected_previous := NULL;
    v_last_sequence := -1;
  ELSE
    IF v_head.revision <> p_expected_revision THEN RAISE EXCEPTION 'STALE_HEAD'; END IF;
    IF v_head.writer_generation <> p_writer_generation THEN RAISE EXCEPTION 'STALE_FENCE'; END IF;
    v_effective_state_json := COALESCE(p_state_json, v_head.state_json);
    v_expected_previous := v_head.ledger_head_digest;
    v_last_sequence := v_head.sequence;
  END IF;
  IF jsonb_typeof(p_events) <> 'array' OR jsonb_array_length(p_events) = 0 THEN RAISE EXCEPTION 'EMPTY_SETTLEMENT'; END IF;
  FOR v_event IN SELECT value FROM jsonb_array_elements(p_events) LOOP
    v_index := v_index + 1;
    IF coalesce(v_event->>'event_id', '') = '' OR coalesce(v_event->>'event_type', '') = '' OR coalesce(v_event->>'digest', '') = '' THEN
      RAISE EXCEPTION 'INVALID_EVENT';
    END IF;
    IF (v_event->>'sequence')::INTEGER <> v_last_sequence + 1 THEN RAISE EXCEPTION 'NONCONTIGUOUS_SEQUENCE'; END IF;
    IF coalesce(v_event->>'previous_digest', '') <> coalesce(v_expected_previous, '') THEN RAISE EXCEPTION 'DIGEST_LINEAGE_MISMATCH'; END IF;
    SELECT * INTO v_existing_event FROM public.noema_settled_events WHERE event_id = v_event->>'event_id';
    IF FOUND AND (
      v_existing_event.world_id <> p_world_id OR
      coalesce(v_existing_event.settlement_id, '') <> p_settlement_id OR
      coalesce(v_existing_event.canonical_digest, '') <> v_event->>'digest' OR
      coalesce(v_existing_event.previous_digest, '') <> coalesce(v_event->>'previous_digest', '')
    ) THEN
      RAISE EXCEPTION 'DUPLICATE_EVENT_CONFLICT';
    END IF;
    INSERT INTO public.noema_settled_events(event_id,event_type,sequence,cycle,world_id,player_id,controller_id,session_id,payload,settlement_id,canonical_digest,previous_digest)
    VALUES (v_event->>'event_id',v_event->>'event_type',(v_event->>'sequence')::INTEGER,(v_event->>'cycle')::INTEGER,p_world_id,v_event->>'player_id',nullif(v_event->>'controller_id',''),nullif(v_event->>'session_id',''),coalesce(v_event->'payload','{}'::jsonb),p_settlement_id,v_event->>'digest',nullif(v_event->>'previous_digest',''))
    ON CONFLICT (event_id) DO NOTHING;
    v_last_sequence := (v_event->>'sequence')::INTEGER;
    v_last_event_id := v_event->>'event_id';
    v_last_digest := v_event->>'digest';
    v_expected_previous := v_last_digest;
  END LOOP;
  INSERT INTO public.noema_world_heads(world_id,sequence,cycle,genesis_id,status,settlement_health,state_json,revision,ledger_head_event_id,state_digest,writer_generation,canonicalization_version,canonical_state_json,ledger_head_digest)
  VALUES (p_world_id,v_last_sequence,(p_events->-1->>'cycle')::INTEGER,p_genesis_id,p_status,p_settlement_health,v_effective_state_json,p_expected_revision + 1,v_last_event_id,p_state_digest,p_writer_generation,'noema-jcs/1',p_canonical_state_json,v_last_digest)
  ON CONFLICT (world_id) DO UPDATE SET sequence=excluded.sequence,cycle=excluded.cycle,genesis_id=excluded.genesis_id,status=excluded.status,settlement_health=excluded.settlement_health,state_json=COALESCE(p_state_json, public.noema_world_heads.state_json),revision=excluded.revision,ledger_head_event_id=excluded.ledger_head_event_id,state_digest=excluded.state_digest,writer_generation=excluded.writer_generation,canonicalization_version=excluded.canonicalization_version,canonical_state_json=excluded.canonical_state_json,ledger_head_digest=excluded.ledger_head_digest,updated_at=now();
  INSERT INTO public.noema_canonical_settlements(settlement_id,world_id,revision,sequence,writer_generation,state_digest,ledger_head_event_id,ledger_head_digest,request_binding_digest)
  VALUES (p_settlement_id,p_world_id,p_expected_revision + 1,v_last_sequence,p_writer_generation,p_state_digest,v_last_event_id,v_last_digest,v_binding);
  RETURN jsonb_build_object('ok', true, 'idempotent', false, 'revision', p_expected_revision + 1, 'sequence', v_last_sequence);
END;
$$;

REVOKE ALL ON FUNCTION public.noema_commit_canonical_settlement_internal(TEXT,TEXT,BIGINT,TEXT,TEXT,TEXT,TEXT,JSONB,TEXT,TEXT,JSONB,BOOLEAN)
  FROM PUBLIC, anon, authenticated, service_role;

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
      OR NULLIF(p_state_digest, '') IS NULL
      OR (p_canonical_state_json IS NOT NULL AND (
        p_state_json IS NULL OR p_state_json IS DISTINCT FROM p_canonical_state_json::JSONB
      )) THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT';
  END IF;

  v_fingerprint := sha256(convert_to(jsonb_build_array(
    p_world_id, p_expected_revision, p_writer_generation, p_genesis_id, p_status,
    p_settlement_health, p_state_json, p_canonical_state_json, p_state_digest,
    p_events, p_allow_bootstrap
  )::TEXT, 'UTF8'));

  PERFORM pg_advisory_xact_lock(hashtextextended(p_world_id, 713249));
  SELECT * INTO v_receipt FROM public.noema_canonical_settlements
    WHERE settlement_id = p_settlement_id;
  IF FOUND THEN
    IF v_receipt.world_id <> p_world_id THEN
      RAISE EXCEPTION 'SETTLEMENT_CONFLICT';
    END IF;
    IF v_receipt.request_fingerprint IS NOT NULL AND v_receipt.request_fingerprint = v_fingerprint THEN
      RETURN jsonb_build_object(
        'ok', true, 'idempotent', true, 'revision', v_receipt.revision, 'sequence', v_receipt.sequence
      );
    END IF;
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

  IF v_ack->'idempotent' IS DISTINCT FROM 'false'::JSONB THEN
    RAISE EXCEPTION 'SETTLEMENT_CONFLICT';
  END IF;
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

DROP FUNCTION public.noema_commit_command_settlement(
  TEXT,TEXT,BIGINT,TEXT,TEXT,TEXT,TEXT,JSONB,TEXT,TEXT,JSONB,TEXT,TEXT,TEXT,JSONB,BOOLEAN
);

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
  p_allow_bootstrap BOOLEAN DEFAULT false,
  p_force_checkpoint BOOLEAN DEFAULT false
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_ack JSONB;
BEGIN
  IF p_force_checkpoint IS NULL THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT';
  END IF;
  IF p_force_checkpoint AND p_state_json IS NULL THEN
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
    p_status, p_settlement_health, p_state_json, p_canonical_state_json, p_state_digest, p_events,
    p_allow_bootstrap
  );
  IF v_ack->'idempotent' IS DISTINCT FROM 'false'::JSONB THEN
    RAISE EXCEPTION 'SETTLEMENT_CONFLICT';
  END IF;

  INSERT INTO public.noema_command_settlements(
    world_id, actor_id, idempotency_key, command_identity, intent_digest, settlement_id, outcome
  ) VALUES (
    p_world_id, p_actor_id, p_idempotency_key,
    sha256(convert_to(jsonb_build_array(p_world_id, p_actor_id, p_idempotency_key)::TEXT, 'UTF8')),
    p_intent_digest, p_settlement_id, p_outcome
  );
  RETURN v_ack;
END;
$$;

REVOKE ALL ON FUNCTION public.noema_commit_command_settlement(TEXT,TEXT,BIGINT,TEXT,TEXT,TEXT,TEXT,JSONB,TEXT,TEXT,JSONB,TEXT,TEXT,TEXT,JSONB,BOOLEAN,BOOLEAN)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.noema_commit_command_settlement(TEXT,TEXT,BIGINT,TEXT,TEXT,TEXT,TEXT,JSONB,TEXT,TEXT,JSONB,TEXT,TEXT,TEXT,JSONB,BOOLEAN,BOOLEAN)
  TO service_role;

RESET statement_timeout;
RESET lock_timeout;
