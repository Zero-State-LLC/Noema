-- Disposable qualification only. Install alongside the ordinary Writer in the isolated fixture DB.
CREATE SCHEMA fixture_fulfillment;
REVOKE ALL ON SCHEMA fixture_fulfillment FROM PUBLIC, anon, authenticated;
CREATE TABLE fixture_fulfillment.scope (
  world_id text NOT NULL CHECK (world_id ~ '^test[.]hosted-canonical[.]fixture-commission-[0-9a-f]{10}$'),
  genesis_id text NOT NULL CHECK (genesis_id <> ''),
  actor_id text NOT NULL CHECK (actor_id <> ''),
  controller_id text NOT NULL CHECK (controller_id <> ''),
  PRIMARY KEY (world_id, genesis_id, actor_id)
);
CREATE TABLE fixture_fulfillment.origin (
  settlement_id text PRIMARY KEY REFERENCES public.noema_canonical_settlements(settlement_id),
  genesis_id text NOT NULL,
  controller_id text NOT NULL,
  expected_revision bigint NOT NULL,
  expected_sequence integer NOT NULL,
  request_id text NOT NULL
);
REVOKE ALL ON ALL TABLES IN SCHEMA fixture_fulfillment FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.fixture_get_fulfillment_receipt(
  p_world_id text, p_genesis_id text, p_actor_id text, p_controller_id text,
  p_expected_revision bigint, p_expected_sequence integer,
  p_idempotency_key text, p_intent_digest text, p_request_id text,
  p_resolve_stale boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_outcome jsonb;
  v_revision bigint;
  v_sequence integer;
BEGIN
  IF p_expected_revision IS NULL OR p_expected_revision < 1 OR p_expected_sequence IS NULL OR p_expected_sequence < 0
     OR nullif(p_idempotency_key, '') IS NULL OR nullif(p_request_id, '') IS NULL OR
     NOT EXISTS (SELECT 1 FROM fixture_fulfillment.scope
                 WHERE (world_id, genesis_id, actor_id, controller_id) =
                       (p_world_id, p_genesis_id, p_actor_id, p_controller_id)) THEN
    RAISE EXCEPTION 'FIXTURE_FULFILLMENT_SCOPE_REFUSED';
  END IF;

  -- Serialize with both ordinary and guarded mutations. A replay can cross revision
  -- changes within this genesis, but cannot disclose a receipt from a replaced genesis.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_world_id, 713249));
  SELECT revision, sequence INTO v_revision, v_sequence FROM public.noema_world_heads
  WHERE world_id = p_world_id AND genesis_id = p_genesis_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'FIXTURE_FULFILLMENT_SCOPE_REFUSED'; END IF;
  v_outcome := public.noema_get_command_settlement(p_world_id, p_actor_id, p_idempotency_key, p_intent_digest);
  IF v_outcome = 'null'::jsonb THEN
    -- Return a terminal refusal only when the same lock proves strict scoped
    -- receipt absence and fences all future commits based on these coordinates.
    IF p_resolve_stale IS TRUE AND
       (v_revision > p_expected_revision OR v_sequence > p_expected_sequence) THEN
      RETURN '{"status":"stale_head"}'::jsonb;
    END IF;
    RETURN v_outcome;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM fixture_fulfillment.origin o
    JOIN public.noema_command_settlements c USING (settlement_id)
    WHERE c.command_identity = sha256(convert_to(jsonb_build_array(p_world_id, p_actor_id, p_idempotency_key)::text, 'UTF8'))
    AND (o.genesis_id, o.controller_id, o.expected_revision, o.expected_sequence, o.request_id) =
        (p_genesis_id, p_controller_id, p_expected_revision, p_expected_sequence, p_request_id)
  ) OR v_outcome #>> '{outcome,request_id}' IS DISTINCT FROM p_request_id
    OR v_outcome #>> '{outcome,provenance,player_id}' IS DISTINCT FROM p_actor_id
    OR v_outcome #>> '{outcome,provenance,controller_id}' IS DISTINCT FROM p_controller_id THEN
    RAISE EXCEPTION 'FIXTURE_FULFILLMENT_SCOPE_REFUSED';
  END IF;
  RETURN v_outcome;
END;
$$;

CREATE FUNCTION public.fixture_commit_fulfillment(
  p_settlement_id text, p_world_id text, p_expected_revision bigint, p_expected_sequence integer,
  p_writer_generation text, p_genesis_id text, p_status text, p_settlement_health text,
  p_state_json jsonb, p_canonical_state_json text, p_state_digest text, p_events jsonb,
  p_actor_id text, p_controller_id text, p_idempotency_key text, p_intent_digest text, p_outcome jsonb,
  p_allow_bootstrap boolean DEFAULT false, p_force_checkpoint boolean DEFAULT false,
  p_is_checkpoint boolean DEFAULT NULL, p_delta_patch jsonb DEFAULT NULL, p_peer_receipts jsonb DEFAULT '[]'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_head public.noema_world_heads%ROWTYPE;
  v_previous jsonb;
  v_ack jsonb;
  v_request_id text;
BEGIN
  v_request_id := p_outcome->>'request_id';
  IF p_allow_bootstrap IS DISTINCT FROM false OR p_peer_receipts IS DISTINCT FROM '[]'::jsonb
     OR p_status IS DISTINCT FROM 'ACTIVE' OR p_settlement_health IS DISTINCT FROM 'HEALTHY' THEN
    RAISE EXCEPTION 'FIXTURE_FULFILLMENT_SCOPE_REFUSED';
  END IF;
  v_previous := public.fixture_get_fulfillment_receipt(
    p_world_id, p_genesis_id, p_actor_id, p_controller_id, p_expected_revision, p_expected_sequence,
    p_idempotency_key, p_intent_digest, v_request_id
  );
  IF v_previous <> 'null'::jsonb THEN RETURN v_previous; END IF;

  -- The previous function took the ordinary Writer's lock in this transaction.
  SELECT * INTO v_head FROM public.noema_world_heads WHERE world_id = p_world_id FOR UPDATE;
  IF NOT FOUND OR v_head.genesis_id IS DISTINCT FROM p_genesis_id
     OR v_head.writer_generation IS DISTINCT FROM p_writer_generation
     OR v_head.revision IS DISTINCT FROM p_expected_revision
     OR v_head.sequence IS DISTINCT FROM p_expected_sequence
     OR v_head.status IS DISTINCT FROM 'ACTIVE' OR v_head.settlement_health IS DISTINCT FROM 'HEALTHY' THEN
    RAISE EXCEPTION 'FIXTURE_FULFILLMENT_HEAD_REFUSED';
  END IF;

  IF p_outcome->'ok' IS DISTINCT FROM 'true'::jsonb
     OR p_outcome #>> '{provenance,player_id}' IS DISTINCT FROM p_actor_id
     OR p_outcome #>> '{provenance,controller_id}' IS DISTINCT FROM p_controller_id
     OR jsonb_typeof(p_events) IS DISTINCT FROM 'array' OR p_events = '[]'::jsonb
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_events) e
                WHERE e->>'player_id' IS DISTINCT FROM p_actor_id
                   OR e->>'controller_id' IS DISTINCT FROM p_controller_id) THEN
    RAISE EXCEPTION 'FIXTURE_FULFILLMENT_SCOPE_REFUSED';
  END IF;

  v_ack := public.noema_commit_command_settlement(
    p_settlement_id, p_world_id, p_expected_revision, p_writer_generation, p_genesis_id,
    p_status, p_settlement_health, p_state_json, p_canonical_state_json, p_state_digest, p_events,
    p_actor_id, p_idempotency_key, p_intent_digest, p_outcome,
    p_allow_bootstrap, p_force_checkpoint, p_is_checkpoint, p_delta_patch, p_peer_receipts
  );
  IF v_ack->'idempotent' IS DISTINCT FROM 'false'::jsonb THEN
    RAISE EXCEPTION 'FIXTURE_FULFILLMENT_SCOPE_REFUSED';
  END IF;
  INSERT INTO fixture_fulfillment.origin VALUES (
    p_settlement_id, p_genesis_id, p_controller_id, p_expected_revision, p_expected_sequence, v_request_id
  );
  RETURN v_ack;
END;
$$;

REVOKE ALL ON FUNCTION public.fixture_get_fulfillment_receipt(
  text,text,text,text,bigint,integer,text,text,text,boolean
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fixture_commit_fulfillment(
  text,text,bigint,integer,text,text,text,text,jsonb,text,text,jsonb,text,text,text,text,jsonb,boolean,boolean,boolean,jsonb,jsonb
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fixture_get_fulfillment_receipt(
  text,text,text,text,bigint,integer,text,text,text,boolean
) TO service_role;
GRANT EXECUTE ON FUNCTION public.fixture_commit_fulfillment(
  text,text,bigint,integer,text,text,text,text,jsonb,text,text,jsonb,text,text,text,text,jsonb,boolean,boolean,boolean,jsonb,jsonb
) TO service_role;
