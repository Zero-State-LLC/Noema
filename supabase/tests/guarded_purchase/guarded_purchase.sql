-- Disposable fixture-only API. The Worker remains responsible for trade semantics.
CREATE SCHEMA fixture_purchase;
REVOKE ALL ON SCHEMA fixture_purchase FROM PUBLIC;
GRANT USAGE ON SCHEMA fixture_purchase TO service_role;

CREATE TABLE fixture_purchase.origins (
  settlement_id text PRIMARY KEY REFERENCES public.noema_canonical_settlements(settlement_id),
  genesis_id text NOT NULL,
  expected_revision bigint NOT NULL,
  expected_sequence integer NOT NULL
);

CREATE FUNCTION fixture_purchase.commit_guarded(
  p_settlement_id text,
  p_world_id text,
  p_expected_revision bigint,
  p_expected_sequence integer,
  p_writer_generation text,
  p_genesis_id text,
  p_state_json jsonb,
  p_canonical_state_json text,
  p_state_digest text,
  p_events jsonb,
  p_actor_id text,
  p_idempotency_key text,
  p_intent_digest text,
  p_outcome jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_origin fixture_purchase.origins%ROWTYPE;
  v_head public.noema_world_heads%ROWTYPE;
  v_receipt jsonb;
  v_ack jsonb;
BEGIN
  IF p_world_id IS NULL OR p_world_id NOT LIKE 'test.hosted-canonical.fixture-genesis-%'
     OR NULLIF(p_genesis_id, '') IS NULL
     OR p_expected_revision IS NULL OR p_expected_sequence IS NULL THEN
    RAISE EXCEPTION 'INVALID_GUARDED_PURCHASE';
  END IF;

  -- The same transaction lock serializes the shipping command and legacy Writers.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_world_id, 713249));
  v_receipt := public.noema_get_command_settlement(
    p_world_id, p_actor_id, p_idempotency_key, p_intent_digest
  );
  IF v_receipt <> 'null'::jsonb THEN
    SELECT origin.* INTO v_origin
      FROM public.noema_command_settlements AS receipt
      JOIN fixture_purchase.origins AS origin USING (settlement_id)
      WHERE receipt.command_identity = sha256(
        convert_to(jsonb_build_array(p_world_id, p_actor_id, p_idempotency_key)::text, 'UTF8')
      );
    IF NOT FOUND OR v_origin.genesis_id IS DISTINCT FROM p_genesis_id
       OR v_origin.expected_revision IS DISTINCT FROM p_expected_revision
       OR v_origin.expected_sequence IS DISTINCT FROM p_expected_sequence THEN
      RAISE EXCEPTION 'GUARDED_ORIGIN_CONFLICT';
    END IF;
  ELSE
    SELECT * INTO v_head FROM public.noema_world_heads WHERE world_id = p_world_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'MISSING_CANONICAL_HEAD'; END IF;
    IF v_head.genesis_id IS DISTINCT FROM p_genesis_id THEN RAISE EXCEPTION 'STALE_GENESIS'; END IF;
    IF v_head.revision IS DISTINCT FROM p_expected_revision
       OR v_head.sequence IS DISTINCT FROM p_expected_sequence THEN
      RAISE EXCEPTION 'STALE_HEAD';
    END IF;
  END IF;

  -- Keep the row locked through the existing ledger, head and receipt writes.
  v_ack := public.noema_commit_command_settlement(
    p_settlement_id, p_world_id, p_expected_revision, p_writer_generation, p_genesis_id,
    'ACTIVE', 'HEALTHY', p_state_json, p_canonical_state_json, p_state_digest, p_events,
    p_actor_id, p_idempotency_key, p_intent_digest, p_outcome,
    p_allow_bootstrap := false, p_force_checkpoint := true
  );
  IF v_ack->'idempotent' = 'false'::jsonb THEN
    INSERT INTO fixture_purchase.origins VALUES (
      p_settlement_id, p_genesis_id, p_expected_revision, p_expected_sequence
    );
  END IF;
  RETURN v_ack;
END;
$$;

REVOKE ALL ON FUNCTION fixture_purchase.commit_guarded(
  text,text,bigint,integer,text,text,jsonb,text,text,jsonb,text,text,text,jsonb
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fixture_purchase.commit_guarded(
  text,text,bigint,integer,text,text,jsonb,text,text,jsonb,text,text,text,jsonb
) TO service_role;
