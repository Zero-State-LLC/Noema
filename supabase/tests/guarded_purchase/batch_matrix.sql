CREATE FUNCTION pg_temp.tempo_batch(
  world text, variant text, genesis text DEFAULT 'fixture.genesis.a',
  expected_rev bigint DEFAULT 1, expected_seq integer DEFAULT 0,
  writer text DEFAULT 'fixture.writer', refused_reason text DEFAULT 'NOT_FOUND',
  settlement_suffix text DEFAULT 'batch', refused_request text DEFAULT 'request.refused', probe boolean DEFAULT false, recovery boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  events jsonb := '[]'::jsonb;
  primary_slot jsonb;
  peers jsonb := '[]'::jsonb;
  refusals jsonb := jsonb_build_array(jsonb_build_object(
    'actor_id','player.refused','controller_id','ctrl.refused','idempotency_key','refused',
    'request_id',refused_request,'intent_digest','sha256:' || repeat('2',64),'reason',refused_reason
  ));
  event_ids text[] := CASE WHEN variant = 'refuse' THEN ARRAY['FIXTURE_TEMPO_BATCH_ADVANCED']
     ELSE ARRAY['MOVE', 'RESOURCE_TRANSFER', 'RESOURCE_TRANSFER', 'TRADE_ACCEPTED'] END;
  state jsonb;
  kind text;
  head_digest text := 'sha256:' || repeat('0',64);
  event_digest text;
  seq integer := expected_seq;
BEGIN
  IF variant <> 'refuse' THEN
    primary_slot := jsonb_build_object('actor_id','fixture.buyer','idempotency_key','bought',
      'intent_digest','sha256:' || repeat('3',64),'outcome',
      '{"ok":true,"request_id":"request.bought","provenance":{"player_id":"fixture.buyer","controller_id":"ctrl.buyer"}}'::jsonb);
    peers := jsonb_build_array(jsonb_build_object('actor_id','player.mover','idempotency_key','moved',
      'intent_digest','sha256:' || repeat('4',64),'outcome',
      '{"ok":true,"request_id":"request.moved","provenance":{"player_id":"player.mover","controller_id":"ctrl.mover"}}'::jsonb));
  END IF;
  FOREACH kind IN ARRAY event_ids LOOP
    seq := seq + 1;
    event_digest := 'sha256:' || encode(sha256(convert_to(world || seq::text,'UTF8')),'hex');
    events := events || jsonb_build_array(jsonb_build_object('event_id',world || '.event.' || seq,
      'event_type',kind,'sequence',seq,'cycle',1,'player_id','system.fixture',
      'previous_digest',head_digest,'digest',event_digest));
    head_digest := event_digest;
  END LOOP;
  state := jsonb_build_object('world_id',world,'cycle',1,'sequence',seq,
    'buyer_energy',CASE WHEN variant = 'refuse' THEN 9 ELSE 8 END,
    'seller_lot',CASE WHEN variant = 'refuse' THEN 1 ELSE 0 END);
  IF recovery THEN
    RETURN fixture_tempo.lookup_tempo_batch_recovery(
      world || '.' || settlement_suffix, world, genesis, expected_rev, expected_seq, writer,
      state, 'sha256:' || encode(sha256(convert_to(state::text,'UTF8')),'hex'), events,
      primary_slot, peers, refusals
    );
  END IF;
  IF probe THEN
    RETURN fixture_tempo.lookup_tempo_batch_ack(
      world || '.' || settlement_suffix, world, genesis, expected_rev, expected_seq, writer,
      state, 'sha256:' || encode(sha256(convert_to(state::text,'UTF8')),'hex'), events,
      primary_slot, peers, refusals
    );
  END IF;
  RETURN fixture_tempo.commit_tempo_batch(
    world || '.' || settlement_suffix, world, genesis, expected_rev, expected_seq, writer,
    state, 'sha256:' || encode(sha256(convert_to(state::text,'UTF8')),'hex'), events,
    primary_slot, peers, refusals
  );
END;
$$;
