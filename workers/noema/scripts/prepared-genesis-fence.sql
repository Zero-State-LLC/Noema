-- Disposable qualification wrapper around the scoped primary Writer.
CREATE FUNCTION public.receipt_fixture_commit_prepared(
  p_settlement_id text, p_world_id text, p_expected_revision bigint, p_writer_generation text,
  p_genesis_id text, p_status text, p_settlement_health text, p_state_json jsonb,
  p_canonical_state_json text, p_state_digest text, p_events jsonb, p_actor_id text,
  p_idempotency_key text, p_intent_digest text, p_outcome jsonb, p_allow_bootstrap boolean,
  p_force_checkpoint boolean, p_is_checkpoint boolean, p_delta_patch jsonb, p_peer_receipts jsonb,
  p_scope_controller_id text, p_expected_prepared_genesis_id text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $prepared$
DECLARE
  v_locked_genesis text;
BEGIN
  IF p_world_id IS NULL OR p_world_id = '' OR p_expected_prepared_genesis_id IS NULL
     OR p_expected_prepared_genesis_id = '' OR p_allow_bootstrap IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'INVALID_FIXTURE_PREPARED_SCOPE';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_world_id, 713249));
  SELECT genesis_id INTO v_locked_genesis FROM public.noema_world_heads
    WHERE world_id = p_world_id FOR UPDATE;
  IF v_locked_genesis IS DISTINCT FROM p_expected_prepared_genesis_id THEN
    RAISE EXCEPTION 'FIXTURE_PREPARED_GENESIS_MISMATCH';
  END IF;
  IF p_genesis_id IS DISTINCT FROM p_expected_prepared_genesis_id THEN
    RAISE EXCEPTION 'FIXTURE_CANDIDATE_GENESIS_MISMATCH';
  END IF;

  RETURN public.receipt_fixture_commit_primary(
    p_settlement_id, p_world_id, p_expected_revision, p_writer_generation,
    p_genesis_id, p_status, p_settlement_health, p_state_json,
    p_canonical_state_json, p_state_digest, p_events, p_actor_id,
    p_idempotency_key, p_intent_digest, p_outcome, p_allow_bootstrap,
    p_force_checkpoint, p_is_checkpoint, p_delta_patch, p_peer_receipts, p_scope_controller_id
  );
END;
$prepared$;
REVOKE ALL ON FUNCTION public.receipt_fixture_commit_prepared(
  text,text,bigint,text,text,text,text,jsonb,text,text,jsonb,text,text,text,jsonb,boolean,boolean,boolean,jsonb,jsonb,text,text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.receipt_fixture_commit_prepared(
  text,text,bigint,text,text,text,text,jsonb,text,text,jsonb,text,text,text,jsonb,boolean,boolean,boolean,jsonb,jsonb,text,text
) TO service_role;
