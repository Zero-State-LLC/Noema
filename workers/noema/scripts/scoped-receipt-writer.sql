-- Isolated candidate. Run only on the disposable qualification database.
CREATE TABLE public.receipt_fixture_scope (
  command_identity bytea PRIMARY KEY REFERENCES public.noema_command_settlements(command_identity),
  genesis_id text NOT NULL CHECK (genesis_id <> ''),
  controller_id text NOT NULL CHECK (controller_id <> '')
);
ALTER TABLE public.receipt_fixture_scope ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.receipt_fixture_scope FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.receipt_fixture_commit_primary(
  p_settlement_id text, p_world_id text, p_expected_revision bigint, p_writer_generation text,
  p_genesis_id text, p_status text, p_settlement_health text, p_state_json jsonb,
  p_canonical_state_json text, p_state_digest text, p_events jsonb, p_actor_id text,
  p_idempotency_key text, p_intent_digest text, p_outcome jsonb, p_allow_bootstrap boolean,
  p_force_checkpoint boolean, p_is_checkpoint boolean, p_delta_patch jsonb, p_peer_receipts jsonb,
  p_scope_controller_id text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $primary$
DECLARE
  v_ack jsonb;
  v_genesis text;
  v_identity bytea;
  v_scope_rows integer;
BEGIN
  IF p_world_id IS NULL OR p_world_id = '' OR p_genesis_id IS NULL OR p_genesis_id = ''
     OR p_actor_id IS NULL OR p_actor_id = '' OR p_scope_controller_id IS NULL
     OR p_scope_controller_id = '' OR p_scope_controller_id <> btrim(p_scope_controller_id)
     OR length(p_scope_controller_id) > 256 OR p_scope_controller_id ~ '[[:cntrl:]]'
     OR p_outcome->'provenance'->>'player_id' IS DISTINCT FROM p_actor_id
     OR p_outcome->'provenance'->>'controller_id' IS DISTINCT FROM p_scope_controller_id
     OR p_outcome->'settled' IS DISTINCT FROM 'true'::jsonb THEN
    RAISE EXCEPTION 'INVALID_FIXTURE_RECEIPT_SCOPE';
  END IF;

  -- The lock key and ordering match the existing authoritative command Writer.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_world_id, 713249));
  SELECT genesis_id INTO v_genesis FROM public.noema_world_heads
    WHERE world_id = p_world_id FOR UPDATE;
  IF v_genesis IS DISTINCT FROM p_genesis_id THEN
    RAISE EXCEPTION 'FIXTURE_GENESIS_MISMATCH';
  END IF;
  v_identity := sha256(convert_to(jsonb_build_array(p_world_id, p_actor_id, p_idempotency_key)::text, 'UTF8'));

  v_ack := public.noema_commit_command_settlement(
    p_settlement_id, p_world_id, p_expected_revision, p_writer_generation,
    p_genesis_id, p_status, p_settlement_health, p_state_json,
    p_canonical_state_json, p_state_digest, p_events, p_actor_id,
    p_idempotency_key, p_intent_digest, p_outcome, p_allow_bootstrap,
    p_force_checkpoint, p_is_checkpoint, p_delta_patch, p_peer_receipts
  );

  IF v_ack->'idempotent' IS NOT DISTINCT FROM 'true'::jsonb THEN
    IF v_ack->'outcome'->'provenance'->>'player_id' IS DISTINCT FROM p_actor_id
       OR v_ack->'outcome'->'provenance'->>'controller_id' IS DISTINCT FROM p_scope_controller_id
       OR NOT EXISTS (
         SELECT 1 FROM public.receipt_fixture_scope
         WHERE command_identity = v_identity AND genesis_id = p_genesis_id AND controller_id = p_scope_controller_id
       ) THEN
      RAISE EXCEPTION 'FIXTURE_RECEIPT_SCOPE_UNRESOLVED';
    END IF;
  ELSIF v_ack->'idempotent' IS NOT DISTINCT FROM 'false'::jsonb THEN
    -- The primary command identity excludes inherited tempo peer rows.
    INSERT INTO public.receipt_fixture_scope(command_identity, genesis_id, controller_id)
      SELECT r.command_identity, p_genesis_id, p_scope_controller_id
      FROM public.noema_command_settlements AS r
      WHERE r.command_identity = v_identity
        AND r.world_id = p_world_id AND r.actor_id = p_actor_id AND r.idempotency_key = p_idempotency_key
        AND r.settlement_id = p_settlement_id AND r.intent_digest = p_intent_digest AND r.outcome = p_outcome;
    GET DIAGNOSTICS v_scope_rows = ROW_COUNT;
    IF v_scope_rows <> 1 THEN
      RAISE EXCEPTION 'FIXTURE_RECEIPT_SCOPE_INSERT_FAILED';
    END IF;
  ELSE
    RAISE EXCEPTION 'FIXTURE_RECEIPT_SCOPE_INSERT_FAILED';
  END IF;
  RETURN v_ack;
END;
$primary$;
REVOKE ALL ON FUNCTION public.receipt_fixture_commit_primary(
  text,text,bigint,text,text,text,text,jsonb,text,text,jsonb,text,text,text,jsonb,boolean,boolean,boolean,jsonb,jsonb,text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.receipt_fixture_commit_primary(
  text,text,bigint,text,text,text,text,jsonb,text,text,jsonb,text,text,text,jsonb,boolean,boolean,boolean,jsonb,jsonb,text
) TO service_role;

CREATE FUNCTION public.receipt_fixture_resolve(
  p_world_id text, p_genesis_id text, p_actor_id text, p_controller_id text,
  p_idempotency_key text, p_intent_digest text
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $resolve$
  SELECT COALESCE((
    SELECT jsonb_build_object('status', 'COMMITTED', 'genesis_id', proof.genesis_id,
      'revision', settlement.revision, 'sequence', settlement.sequence, 'outcome', receipt.outcome)
    FROM public.noema_command_settlements AS receipt
    JOIN public.noema_canonical_settlements AS settlement ON settlement.settlement_id = receipt.settlement_id
    JOIN public.receipt_fixture_scope AS proof ON proof.command_identity = receipt.command_identity
    JOIN public.noema_world_heads AS head ON head.world_id = receipt.world_id
    WHERE receipt.command_identity = sha256(convert_to(jsonb_build_array(p_world_id, p_actor_id, p_idempotency_key)::text, 'UTF8'))
      AND receipt.world_id = p_world_id AND settlement.world_id = p_world_id
      AND head.genesis_id = p_genesis_id AND proof.genesis_id = p_genesis_id
      AND receipt.actor_id = p_actor_id AND proof.controller_id = p_controller_id
      AND receipt.idempotency_key = p_idempotency_key AND receipt.intent_digest = p_intent_digest
      AND receipt.outcome->'settled' = 'true'::jsonb
      AND receipt.outcome->'provenance'->>'player_id' = p_actor_id
      AND receipt.outcome->'provenance'->>'controller_id' = p_controller_id
  ), jsonb_build_object('status', 'UNRESOLVED'));
$resolve$;
REVOKE ALL ON FUNCTION public.receipt_fixture_resolve(text,text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.receipt_fixture_resolve(text,text,text,text,text,text) TO service_role;
