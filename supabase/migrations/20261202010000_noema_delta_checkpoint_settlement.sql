-- Wave 3 (S11 + S12):
-- S11: Delta-event + periodic checkpoint settlement (O(delta) Postgres path).
--   - Adds public.noema_world_checkpoints for immutable periodic full snapshots.
--   - Adds checkpoint_revision pointer on public.noema_world_heads and
--     is_checkpoint / checkpoint_revision / delta_patch metadata on
--     public.noema_canonical_settlements.
--   - Extends public.noema_commit_command_settlement with p_is_checkpoint and
--     p_delta_patch while keeping full-snapshot commits as the safe default
--     when p_state_json IS NOT NULL and p_is_checkpoint IS NULL.
--   - Preserves the 12-argument public.noema_commit_canonical_settlement receipt
--     wrapper intact (tests/test_command_receipt_migration_order.py).
-- S12: Co-resolved tempo peer durable SQL receipts.
--   - Allows multiple actors settled in the same atomic transaction to share
--     settlement_id in public.noema_command_settlements (still keyed uniquely by
--     command_identity = sha256([world_id, actor_id, idempotency_key])).
--   - Extends public.noema_commit_command_settlement with
--     p_peer_receipts JSONB DEFAULT '[]'::JSONB to insert durable receipt rows
--     for every co-resolved peer actor atomically with ON CONFLICT / idempotency
--     conflict protection.
SET lock_timeout = '2s';
SET statement_timeout = '60s';

ALTER TABLE public.noema_world_heads
  ADD COLUMN IF NOT EXISTS checkpoint_revision BIGINT;

UPDATE public.noema_world_heads
  SET checkpoint_revision = revision
  WHERE checkpoint_revision IS NULL AND state_json IS NOT NULL;

ALTER TABLE public.noema_canonical_settlements
  ADD COLUMN IF NOT EXISTS is_checkpoint BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS checkpoint_revision BIGINT,
  ADD COLUMN IF NOT EXISTS delta_patch JSONB;

CREATE INDEX IF NOT EXISTS noema_canonical_settlements_world_rev_idx
  ON public.noema_canonical_settlements (world_id, revision);

CREATE TABLE IF NOT EXISTS public.noema_world_checkpoints (
  world_id TEXT NOT NULL CHECK (world_id <> ''),
  revision BIGINT NOT NULL CHECK (revision >= 1),
  sequence INTEGER NOT NULL CHECK (sequence >= 0),
  cycle INTEGER NOT NULL CHECK (cycle >= 0),
  settlement_id TEXT NOT NULL REFERENCES public.noema_canonical_settlements(settlement_id),
  state_digest TEXT NOT NULL CHECK (state_digest ~ '^sha256:[0-9a-f]{64}$'),
  state_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (world_id, revision)
);

ALTER TABLE public.noema_world_checkpoints ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.noema_world_checkpoints FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.noema_world_checkpoints TO service_role;

CREATE INDEX IF NOT EXISTS noema_world_checkpoints_world_rev_desc_idx
  ON public.noema_world_checkpoints (world_id, revision DESC);

-- S12: Co-resolved tempo peers share one atomic settlement_id while each peer
-- keeps its own unique command_identity primary key.
ALTER TABLE public.noema_command_settlements
  DROP CONSTRAINT IF EXISTS noema_command_settlements_settlement_id_key;

CREATE INDEX IF NOT EXISTS noema_command_settlements_settlement_id_idx
  ON public.noema_command_settlements (settlement_id);

-- Update owner-only internal helper to track checkpoint_revision on world heads
-- without modifying the 12-argument public.noema_commit_canonical_settlement wrapper.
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
  v_effective_checkpoint_revision BIGINT;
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
  PERFORM pg_advisory_xact_lock(hashtextextended(p_settlement_id, 0));
  SELECT * INTO v_existing FROM public.noema_canonical_settlements WHERE settlement_id = p_settlement_id;
  IF FOUND THEN
    IF v_existing.request_binding_digest IS NOT NULL THEN
      IF v_existing.request_binding_digest IS DISTINCT FROM v_binding THEN
        RAISE EXCEPTION 'DUPLICATE_EVENT_CONFLICT';
      END IF;
    ELSE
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
    v_effective_checkpoint_revision := p_expected_revision + 1;
    v_expected_previous := NULL;
    v_last_sequence := -1;
  ELSE
    IF v_head.revision <> p_expected_revision THEN RAISE EXCEPTION 'STALE_HEAD'; END IF;
    IF v_head.writer_generation <> p_writer_generation THEN RAISE EXCEPTION 'STALE_FENCE'; END IF;
    v_effective_state_json := COALESCE(p_state_json, v_head.state_json);
    v_effective_checkpoint_revision := CASE
      WHEN p_state_json IS NOT NULL THEN p_expected_revision + 1
      ELSE COALESCE(v_head.checkpoint_revision, v_head.revision)
    END;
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
  INSERT INTO public.noema_world_heads(world_id,sequence,cycle,genesis_id,status,settlement_health,state_json,revision,checkpoint_revision,ledger_head_event_id,state_digest,writer_generation,canonicalization_version,canonical_state_json,ledger_head_digest)
  VALUES (p_world_id,v_last_sequence,(p_events->-1->>'cycle')::INTEGER,p_genesis_id,p_status,p_settlement_health,v_effective_state_json,p_expected_revision + 1,v_effective_checkpoint_revision,v_last_event_id,p_state_digest,p_writer_generation,'noema-jcs/1',p_canonical_state_json,v_last_digest)
  ON CONFLICT (world_id) DO UPDATE SET sequence=excluded.sequence,cycle=excluded.cycle,genesis_id=excluded.genesis_id,status=excluded.status,settlement_health=excluded.settlement_health,state_json=COALESCE(p_state_json, public.noema_world_heads.state_json),revision=excluded.revision,checkpoint_revision=CASE WHEN p_state_json IS NOT NULL THEN excluded.revision ELSE COALESCE(public.noema_world_heads.checkpoint_revision, public.noema_world_heads.revision) END,ledger_head_event_id=excluded.ledger_head_event_id,state_digest=excluded.state_digest,writer_generation=excluded.writer_generation,canonicalization_version=excluded.canonicalization_version,canonical_state_json=excluded.canonical_state_json,ledger_head_digest=excluded.ledger_head_digest,updated_at=now();
  INSERT INTO public.noema_canonical_settlements(settlement_id,world_id,revision,sequence,writer_generation,state_digest,ledger_head_event_id,ledger_head_digest,request_binding_digest,is_checkpoint,checkpoint_revision)
  VALUES (p_settlement_id,p_world_id,p_expected_revision + 1,v_last_sequence,p_writer_generation,p_state_digest,v_last_event_id,v_last_digest,v_binding,p_state_json IS NOT NULL,v_effective_checkpoint_revision);
  RETURN jsonb_build_object('ok', true, 'idempotent', false, 'revision', p_expected_revision + 1, 'sequence', v_last_sequence);
END;
$$;

REVOKE ALL ON FUNCTION public.noema_commit_canonical_settlement_internal(TEXT,TEXT,BIGINT,TEXT,TEXT,TEXT,TEXT,JSONB,TEXT,TEXT,JSONB,BOOLEAN)
  FROM PUBLIC, anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.noema_commit_command_settlement(
  TEXT,TEXT,BIGINT,TEXT,TEXT,TEXT,TEXT,JSONB,TEXT,TEXT,JSONB,TEXT,TEXT,TEXT,JSONB,BOOLEAN,BOOLEAN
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
    INSERT INTO public.noema_world_checkpoints(
      world_id, revision, sequence, cycle, settlement_id, state_digest, state_json
    ) VALUES (
      p_world_id, v_revision, v_sequence, v_cycle, p_settlement_id, p_state_digest, p_state_json
    )
    ON CONFLICT (world_id, revision) DO NOTHING;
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

  RETURN v_ack || jsonb_build_object(
    'is_checkpoint', v_is_checkpoint,
    'checkpoint_revision', v_checkpoint_revision
  );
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
  v_deltas JSONB;
BEGIN
  IF NULLIF(p_world_id, '') IS NULL THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT';
  END IF;
  SELECT * INTO v_head FROM public.noema_world_heads WHERE world_id = p_world_id;
  IF NOT FOUND THEN RETURN 'null'::JSONB; END IF;

  SELECT * INTO v_cp FROM public.noema_world_checkpoints
    WHERE world_id = p_world_id
    ORDER BY revision DESC
    LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'world_id', v_head.world_id,
      'head_revision', v_head.revision,
      'head_sequence', v_head.sequence,
      'head_cycle', v_head.cycle,
      'head_state_digest', v_head.state_digest,
      'checkpoint_revision', COALESCE(v_head.checkpoint_revision, v_head.revision),
      'checkpoint_state_json', v_head.state_json,
      'deltas', '[]'::JSONB
    );
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'revision', revision,
      'sequence', sequence,
      'settlement_id', settlement_id,
      'state_digest', state_digest,
      'delta_patch', delta_patch
    ) ORDER BY revision ASC
  ), '[]'::JSONB)
  INTO v_deltas
  FROM public.noema_canonical_settlements
  WHERE world_id = p_world_id
    AND revision > v_cp.revision
    AND revision <= v_head.revision;

  RETURN jsonb_build_object(
    'world_id', v_head.world_id,
    'head_revision', v_head.revision,
    'head_sequence', v_head.sequence,
    'head_cycle', v_head.cycle,
    'head_state_digest', v_head.state_digest,
    'checkpoint_revision', v_cp.revision,
    'checkpoint_state_digest', v_cp.state_digest,
    'checkpoint_state_json', v_cp.state_json,
    'deltas', v_deltas
  );
END;
$$;

REVOKE ALL ON FUNCTION public.noema_get_checkpoint_and_deltas(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.noema_get_checkpoint_and_deltas(TEXT) TO service_role;

RESET statement_timeout;
RESET lock_timeout;
