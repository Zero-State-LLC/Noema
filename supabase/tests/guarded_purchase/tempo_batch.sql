-- Isolated fixture. Install only in a disposable test database.
CREATE SCHEMA fixture_tempo;
REVOKE ALL ON SCHEMA fixture_tempo FROM PUBLIC;
GRANT USAGE ON SCHEMA fixture_tempo TO service_role;
CREATE TABLE fixture_tempo.batches (
  settlement_id text PRIMARY KEY REFERENCES public.noema_canonical_settlements(settlement_id),
  world_id text NOT NULL,
  genesis_id text NOT NULL,
  fingerprint bytea NOT NULL
);
CREATE TABLE fixture_tempo.refusals (
  world_id text NOT NULL,
  actor_id text NOT NULL,
  idempotency_key text NOT NULL,
  controller_id text NOT NULL,
  request_id text NOT NULL,
  intent_digest text NOT NULL,
  reason text NOT NULL,
  settlement_id text NOT NULL REFERENCES fixture_tempo.batches(settlement_id),
  PRIMARY KEY (world_id, actor_id, idempotency_key)
);
REVOKE ALL ON fixture_tempo.batches, fixture_tempo.refusals FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION fixture_tempo.batch_fingerprint(
  p_world_id text, p_genesis_id text, p_expected_revision bigint,
  p_expected_sequence integer, p_writer_generation text, p_state_json jsonb, p_state_digest text,
  p_events jsonb, p_primary jsonb, p_peers jsonb, p_refusals jsonb
) RETURNS bytea
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT sha256(convert_to(jsonb_build_array(
  p_world_id, p_genesis_id, p_expected_revision, p_expected_sequence, p_writer_generation,
  p_state_json, p_state_digest, p_events, p_primary, p_peers, p_refusals
  )::text, 'UTF8'))
$$;

REVOKE ALL ON FUNCTION fixture_tempo.batch_fingerprint(text,text,bigint,integer,text,jsonb,text,jsonb,jsonb,jsonb,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION fixture_tempo.commit_tempo_batch(
  p_settlement_id text, p_world_id text, p_genesis_id text, p_expected_revision bigint,
  p_expected_sequence integer, p_writer_generation text, p_state_json jsonb, p_state_digest text,
  p_events jsonb, p_primary jsonb, p_peers jsonb, p_refusals jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_head public.noema_world_heads%ROWTYPE;
  v_existing fixture_tempo.batches%ROWTYPE;
  v_batch bytea;
  v_ack jsonb;
  v_accepted jsonb;
  v_slot record;
BEGIN
  IF p_world_id IS NULL OR p_world_id NOT LIKE 'test.hosted-canonical.fixture-genesis-%'
    OR NULLIF(p_genesis_id, '') IS NULL OR p_expected_revision IS NULL OR p_expected_sequence IS NULL
    OR jsonb_typeof(p_state_json) IS DISTINCT FROM 'object'
    OR p_state_json->>'world_id' IS DISTINCT FROM p_world_id
    OR jsonb_typeof(p_events) IS DISTINCT FROM 'array' OR jsonb_array_length(p_events) = 0
    OR jsonb_typeof(p_peers) IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_refusals) IS DISTINCT FROM 'array'
    OR (p_primary IS NULL AND p_peers <> '[]'::jsonb)
    OR (p_primary IS NOT NULL AND jsonb_typeof(p_primary) <> 'object') THEN
    RAISE EXCEPTION 'INVALID_GUARDED_BATCH';
  END IF;

  v_accepted := CASE WHEN p_primary IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(p_primary) || p_peers END;
  IF v_accepted = '[]'::jsonb AND p_refusals = '[]'::jsonb THEN
    RAISE EXCEPTION 'INVALID_GUARDED_BATCH';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(v_accepted || p_refusals) AS slot(actor_id text, idempotency_key text)
    GROUP BY actor_id, idempotency_key HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'INVALID_GUARDED_BATCH';
  END IF;

  v_batch := fixture_tempo.batch_fingerprint(
    p_world_id, p_genesis_id, p_expected_revision, p_expected_sequence, p_writer_generation,
    p_state_json, p_state_digest, p_events, p_primary, p_peers, p_refusals
  );

  PERFORM pg_advisory_xact_lock(hashtextextended(p_world_id, 713249));
  SELECT * INTO v_existing FROM fixture_tempo.batches WHERE settlement_id = p_settlement_id;
  IF FOUND THEN
    IF v_existing.fingerprint IS DISTINCT FROM v_batch THEN RAISE EXCEPTION 'GUARDED_BATCH_CONFLICT'; END IF;
    SELECT jsonb_build_object('ok', true, 'idempotent', true, 'revision', revision, 'sequence', sequence)
      INTO STRICT v_ack FROM public.noema_canonical_settlements WHERE settlement_id = p_settlement_id;
    RETURN v_ack;
  END IF;

  SELECT * INTO v_head FROM public.noema_world_heads WHERE world_id = p_world_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'MISSING_CANONICAL_HEAD'; END IF;
  IF v_head.genesis_id IS DISTINCT FROM p_genesis_id THEN RAISE EXCEPTION 'STALE_GENESIS'; END IF;
  IF v_head.writer_generation IS DISTINCT FROM p_writer_generation THEN RAISE EXCEPTION 'STALE_FENCE'; END IF;
  IF v_head.revision IS DISTINCT FROM p_expected_revision OR v_head.sequence IS DISTINCT FROM p_expected_sequence THEN
    RAISE EXCEPTION 'STALE_HEAD';
  END IF;

  FOR v_slot IN SELECT * FROM jsonb_to_recordset(v_accepted || p_refusals)
    AS slot(actor_id text, idempotency_key text, intent_digest text)
  LOOP
    IF NULLIF(v_slot.actor_id, '') IS NULL OR NULLIF(v_slot.idempotency_key, '') IS NULL
      OR v_slot.intent_digest IS NULL OR v_slot.intent_digest !~ '^sha256:[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'INVALID_GUARDED_BATCH';
    END IF;
    IF public.noema_get_command_settlement(p_world_id, v_slot.actor_id, v_slot.idempotency_key, v_slot.intent_digest)
      <> 'null'::jsonb OR EXISTS (SELECT 1 FROM fixture_tempo.refusals AS existing
        WHERE existing.world_id = p_world_id AND existing.actor_id = v_slot.actor_id
          AND existing.idempotency_key = v_slot.idempotency_key) THEN
      RAISE EXCEPTION 'GUARDED_SLOT_CONFLICT';
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(v_accepted) AS slot(actor_id text, outcome jsonb)
    WHERE outcome->'provenance'->>'player_id' IS DISTINCT FROM actor_id
      OR NULLIF(outcome->'provenance'->>'controller_id', '') IS NULL
      OR NULLIF(outcome->>'request_id', '') IS NULL
  ) THEN
    RAISE EXCEPTION 'INVALID_GUARDED_ORIGIN';
  END IF;
  FOR v_slot IN SELECT * FROM jsonb_to_recordset(p_refusals)
    AS slot(controller_id text, request_id text, reason text)
  LOOP
    IF NULLIF(v_slot.controller_id, '') IS NULL OR NULLIF(v_slot.request_id, '') IS NULL
      OR v_slot.reason IS NULL OR v_slot.reason NOT IN (
      'FIXTURE_PURCHASE_RESOLVE_REFUSED', 'FIXTURE_PURCHASE_TERMS_REFUSED', 'NOT_FOUND', 'FORBIDDEN', 'BUDGET_EXCEEDED'
    ) THEN
      RAISE EXCEPTION 'INVALID_GUARDED_REFUSAL';
    END IF;
  END LOOP;

  IF p_primary IS NULL THEN
    v_ack := public.noema_commit_canonical_settlement(
      p_settlement_id, p_world_id, p_expected_revision, p_writer_generation, p_genesis_id, 'ACTIVE', 'HEALTHY',
      p_state_json, NULL, p_state_digest, p_events, false
    );
  ELSE
    v_ack := public.noema_commit_command_settlement(
      p_settlement_id, p_world_id, p_expected_revision, p_writer_generation, p_genesis_id, 'ACTIVE', 'HEALTHY',
      p_state_json, NULL, p_state_digest, p_events, p_primary->>'actor_id', p_primary->>'idempotency_key',
      p_primary->>'intent_digest', p_primary->'outcome',
      p_allow_bootstrap := false, p_force_checkpoint := true, p_peer_receipts := p_peers
    );
  END IF;
  IF v_ack->'idempotent' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'GUARDED_BATCH_CONFLICT'; END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(v_accepted) AS slot(actor_id text, idempotency_key text, intent_digest text, outcome jsonb)
    WHERE NOT EXISTS (SELECT 1 FROM public.noema_command_settlements AS receipt
      WHERE receipt.settlement_id = p_settlement_id AND receipt.world_id = p_world_id
        AND receipt.actor_id = slot.actor_id AND receipt.idempotency_key = slot.idempotency_key
        AND receipt.intent_digest = slot.intent_digest AND receipt.outcome = slot.outcome)
  ) THEN
    RAISE EXCEPTION 'GUARDED_SLOT_CONFLICT';
  END IF;
  INSERT INTO fixture_tempo.batches VALUES (p_settlement_id, p_world_id, p_genesis_id, v_batch);
  INSERT INTO fixture_tempo.refusals (world_id, actor_id, idempotency_key, controller_id, request_id, intent_digest, reason, settlement_id)
    SELECT p_world_id, actor_id, idempotency_key, controller_id, request_id, intent_digest, reason, p_settlement_id
    FROM jsonb_to_recordset(p_refusals)
      AS slot(actor_id text, idempotency_key text, controller_id text, request_id text, intent_digest text, reason text);
  RETURN v_ack;
END;
$$;

CREATE FUNCTION fixture_tempo.lookup_tempo_slot(
  p_world_id text, p_genesis_id text, p_actor_id text, p_controller_id text, p_request_id text, p_key text, p_digest text
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT COALESCE(
    (SELECT jsonb_build_object('status', 'refused', 'reason', refusal.reason,
        'revision', settlement.revision, 'sequence', settlement.sequence)
      FROM fixture_tempo.refusals AS refusal
      JOIN fixture_tempo.batches AS batch USING (settlement_id)
      JOIN public.noema_canonical_settlements AS settlement USING (settlement_id)
      WHERE refusal.world_id = p_world_id AND batch.genesis_id = p_genesis_id
        AND refusal.actor_id = p_actor_id AND refusal.controller_id = p_controller_id
        AND refusal.request_id = p_request_id AND refusal.idempotency_key = p_key AND refusal.intent_digest = p_digest),
    (SELECT jsonb_build_object('status', 'found', 'outcome', receipt.outcome,
        'revision', settlement.revision, 'sequence', settlement.sequence)
      FROM public.noema_command_settlements AS receipt
      JOIN fixture_tempo.batches AS batch USING (settlement_id)
      JOIN public.noema_canonical_settlements AS settlement USING (settlement_id)
      WHERE receipt.world_id = p_world_id AND batch.genesis_id = p_genesis_id
        AND receipt.actor_id = p_actor_id AND receipt.outcome->'provenance'->>'controller_id' = p_controller_id
        AND receipt.outcome->'provenance'->>'player_id' = p_actor_id
        AND receipt.outcome->>'request_id' = p_request_id AND receipt.idempotency_key = p_key AND receipt.intent_digest = p_digest),
    '{"status":"unresolved"}'::jsonb
  )
$$;

REVOKE ALL ON FUNCTION fixture_tempo.commit_tempo_batch(text,text,text,bigint,integer,text,jsonb,text,jsonb,jsonb,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION fixture_tempo.lookup_tempo_slot(text,text,text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fixture_tempo.commit_tempo_batch(text,text,text,bigint,integer,text,jsonb,text,jsonb,jsonb,jsonb,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION fixture_tempo.lookup_tempo_slot(text,text,text,text,text,text,text) TO service_role;

CREATE FUNCTION fixture_tempo.lookup_tempo_batch_ack(
  p_settlement_id text, p_world_id text, p_genesis_id text, p_expected_revision bigint,
  p_expected_sequence integer, p_writer_generation text, p_state_json jsonb, p_state_digest text,
  p_events jsonb, p_primary jsonb, p_peers jsonb, p_refusals jsonb
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT COALESCE((
    SELECT jsonb_build_object('ok', true, 'idempotent', true, 'revision', settlement.revision, 'sequence', settlement.sequence)
    FROM fixture_tempo.batches AS batch
    JOIN public.noema_canonical_settlements AS settlement USING (settlement_id)
    WHERE batch.settlement_id = p_settlement_id AND batch.world_id = p_world_id AND batch.genesis_id = p_genesis_id
      AND batch.fingerprint = fixture_tempo.batch_fingerprint(
        p_world_id, p_genesis_id, p_expected_revision, p_expected_sequence, p_writer_generation,
        p_state_json, p_state_digest, p_events, p_primary, p_peers, p_refusals
      )
  ), 'null'::jsonb)
$$;

REVOKE ALL ON FUNCTION fixture_tempo.lookup_tempo_batch_ack(text,text,text,bigint,integer,text,jsonb,text,jsonb,jsonb,jsonb,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fixture_tempo.lookup_tempo_batch_ack(text,text,text,bigint,integer,text,jsonb,text,jsonb,jsonb,jsonb,jsonb)
  TO service_role;

-- Read-only proof of the installed batch and the exact currently readable head.
CREATE FUNCTION fixture_tempo.lookup_tempo_batch_recovery(
  p_settlement_id text, p_world_id text, p_genesis_id text, p_expected_revision bigint,
  p_expected_sequence integer, p_writer_generation text, p_state_json jsonb, p_state_digest text,
  p_events jsonb, p_primary jsonb, p_peers jsonb, p_refusals jsonb
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT COALESCE((
    SELECT jsonb_build_object('revision', h.revision, 'sequence', h.sequence,
        'state_digest', h.state_digest, 'ledger_head_digest', h.ledger_head_digest)
    FROM fixture_tempo.batches AS b
    JOIN public.noema_canonical_settlements AS s USING (settlement_id)
    JOIN public.noema_world_heads AS h ON h.world_id = b.world_id
    WHERE b.settlement_id = p_settlement_id AND b.world_id = p_world_id AND b.genesis_id = p_genesis_id
      AND b.fingerprint = fixture_tempo.batch_fingerprint(
        p_world_id,p_genesis_id,p_expected_revision,p_expected_sequence,p_writer_generation,
        p_state_json,p_state_digest,p_events,p_primary,p_peers,p_refusals
      )
      AND h.genesis_id = b.genesis_id AND h.writer_generation = p_writer_generation
      AND h.revision >= s.revision AND h.sequence >= s.sequence
      AND (
        (h.revision = s.revision AND h.sequence = s.sequence
          AND h.state_digest = s.state_digest AND h.ledger_head_digest = s.ledger_head_digest)
        OR
        (h.revision > s.revision AND h.sequence > s.sequence AND EXISTS (
          SELECT 1 FROM (
            SELECT count(*) AS entries,
              bool_and(sequence = s.sequence + ordinal AND canonical_digest IS NOT NULL
                AND previous_digest IS NOT DISTINCT FROM anchor) AS connected,
              max(canonical_digest) FILTER (WHERE sequence = h.sequence) AS final_digest
            FROM (
              SELECT sequence, canonical_digest, previous_digest,
                row_number() OVER (ORDER BY sequence) AS ordinal,
                lag(canonical_digest, 1, s.ledger_head_digest) OVER (ORDER BY sequence) AS anchor
              FROM public.noema_settled_events
              WHERE world_id = b.world_id AND sequence > s.sequence AND sequence <= h.sequence
            ) AS chain
          ) AS validation
          WHERE entries = h.sequence - s.sequence AND connected AND final_digest = h.ledger_head_digest
        ))
      )
  ), 'null'::jsonb)
$$;
REVOKE ALL ON FUNCTION fixture_tempo.lookup_tempo_batch_recovery(text,text,text,bigint,integer,text,jsonb,text,jsonb,jsonb,jsonb,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fixture_tempo.lookup_tempo_batch_recovery(text,text,text,bigint,integer,text,jsonb,text,jsonb,jsonb,jsonb,jsonb)
  TO service_role;
