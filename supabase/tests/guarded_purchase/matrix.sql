CREATE FUNCTION pg_temp.seed_purchase_world(p_world text) RETURNS jsonb
LANGUAGE sql AS $$
  SELECT public.noema_commit_canonical_settlement(
    p_world || '.seed', p_world, 0, 'fixture.writer', 'fixture.genesis.a',
    'ACTIVE', 'HEALTHY',
    jsonb_build_object('world_id',p_world,'sequence',0,'cycle',0,'buyer_energy',9,'seller_lot',1),
    NULL, 'sha256:' || repeat('1',64),
    jsonb_build_array(jsonb_build_object('event_id',p_world || '.created',
      'event_type','WORLD_BOOTSTRAP','sequence',0,'cycle',0,'player_id','fixture',
      'digest','sha256:' || repeat('0',64))), true
  )
$$;

CREATE FUNCTION pg_temp.purchase(
  p_world text, p_key text, p_genesis text, p_revision bigint DEFAULT 1,
  p_sequence integer DEFAULT 0, p_intent text DEFAULT 'valid', p_guarded boolean DEFAULT true
) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_state jsonb := jsonb_build_object(
    'world_id',p_world,'cycle',0,'sequence',p_sequence + 3,'buyer_energy',8,'seller_lot',0
  );
  v_events jsonb := jsonb_build_array(
    jsonb_build_object('event_id',p_world || '.' || p_key || '.payment','event_type','RESOURCE_TRANSFER',
      'sequence',p_sequence + 1,'cycle',0,'player_id','fixture.buyer',
      'payload',jsonb_build_object('asset','energy','quantity',1),
      'previous_digest','sha256:' || repeat('0',64),'digest','sha256:' || repeat('a',64)),
    jsonb_build_object('event_id',p_world || '.' || p_key || '.delivery','event_type','RESOURCE_TRANSFER',
      'sequence',p_sequence + 2,'cycle',0,'player_id','fixture.buyer',
      'payload',jsonb_build_object('asset','silica','quantity',1),
      'previous_digest','sha256:' || repeat('a',64),'digest','sha256:' || repeat('b',64)),
    jsonb_build_object('event_id',p_world || '.' || p_key || '.accepted','event_type','TRADE_ACCEPTED',
      'sequence',p_sequence + 3,'cycle',0,'player_id','fixture.buyer',
      'previous_digest','sha256:' || repeat('b',64),'digest','sha256:' || repeat('c',64))
  );
  v_digest text := 'sha256:' || encode(sha256(convert_to(p_intent,'UTF8')),'hex');
  v_state_digest text := 'sha256:' || encode(sha256(convert_to(v_state::text,'UTF8')),'hex');
  v_outcome jsonb := jsonb_build_object('ok',true,'request_id',p_key,'events',v_events);
BEGIN
  IF p_guarded THEN
    RETURN fixture_purchase.commit_guarded(
      p_world || '.' || p_key,p_world,p_revision,p_sequence,'fixture.writer',p_genesis,
      v_state,v_state::text,v_state_digest,v_events,'fixture.buyer',p_key,v_digest,v_outcome
    );
  END IF;
  RETURN public.noema_commit_command_settlement(
    p_world || '.' || p_key,p_world,p_revision,'fixture.writer',p_genesis,'ACTIVE','HEALTHY',
    v_state,v_state::text,v_state_digest,v_events,'fixture.buyer',p_key,v_digest,v_outcome,
    p_force_checkpoint := true
  );
END;
$$;
