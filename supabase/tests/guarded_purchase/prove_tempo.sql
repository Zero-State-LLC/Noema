CREATE FUNCTION pg_temp.refuses_origin_write() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'FIXTURE_REFUSAL_WRITE_FAILED';
END;
$$;
CREATE TRIGGER fixture_abort_refusal BEFORE INSERT ON fixture_tempo.refusals
  FOR EACH ROW WHEN (NEW.world_id = 'test.hosted-canonical.fixture-genesis-batch-rollback')
  EXECUTE FUNCTION pg_temp.refuses_origin_write();

DO $$
DECLARE
  mixed constant text := 'test.hosted-canonical.fixture-genesis-batch-mixed';
  rejected constant text := 'test.hosted-canonical.fixture-genesis-batch-refused';
  stale constant text := 'test.hosted-canonical.fixture-genesis-batch-stale';
  rollback_world constant text := 'test.hosted-canonical.fixture-genesis-batch-rollback';
  already_used constant text := 'test.hosted-canonical.fixture-genesis-batch-existing';
  guard_signature constant text := 'fixture_tempo.commit_tempo_batch(text,text,text,bigint,integer,text,jsonb,text,jsonb,jsonb,jsonb,jsonb)';
  batch_lookup_signature constant text := 'fixture_tempo.lookup_tempo_batch_ack(text,text,text,bigint,integer,text,jsonb,text,jsonb,jsonb,jsonb,jsonb)';
  receipt_signature constant text := 'fixture_tempo.lookup_tempo_slot(text,text,text,text,text,text,text)';
  expected jsonb;
  result jsonb;
  item record;
  err text;
BEGIN
  IF has_function_privilege('anon',guard_signature,'EXECUTE') OR
     has_function_privilege('authenticated',receipt_signature,'EXECUTE') OR
     has_function_privilege('authenticated',batch_lookup_signature,'EXECUTE') OR
     NOT has_function_privilege('service_role',batch_lookup_signature,'EXECUTE') OR
     has_table_privilege('service_role','fixture_tempo.refusals','SELECT') OR
     has_table_privilege('service_role','fixture_tempo.batches','INSERT') OR
     NOT has_function_privilege('service_role',guard_signature,'EXECUTE') OR
     NOT has_function_privilege('service_role',receipt_signature,'EXECUTE') THEN
    RAISE EXCEPTION 'Wrong batch fixture grants';
  END IF;
  PERFORM pg_temp.seed_purchase_world(world) FROM unnest(ARRAY[mixed,rejected,stale,rollback_world,already_used]) AS seed(world);
  UPDATE public.noema_world_heads SET genesis_id='fixture.genesis.b' WHERE world_id=stale;

  SET LOCAL ROLE service_role;
  PERFORM public.noema_commit_command_settlement(
    already_used || '.old', already_used, 1, 'fixture.writer', 'fixture.genesis.a', 'ACTIVE', 'HEALTHY',
    jsonb_build_object('world_id',already_used,'cycle',0,'sequence',1), NULL,'sha256:' || repeat('a',64),
    jsonb_build_array(jsonb_build_object('event_id',already_used || '.old-move','event_type','MOVE',
      'sequence',1,'cycle',0,'player_id','player.mover',
      'previous_digest','sha256:' || repeat('0',64),'digest','sha256:' || repeat('5',64))),
    'player.mover','moved','sha256:' || repeat('4',64),
    '{"ok":true,"request_id":"request.moved","provenance":{"player_id":"player.mover","controller_id":"ctrl.mover"}}'::jsonb
  );
  expected := pg_temp.tempo_batch(mixed,'mixed');
  IF expected IS DISTINCT FROM '{"ok":true,"idempotent":false,"revision":2,"sequence":4}'::jsonb THEN
    RAISE EXCEPTION 'Mixed batch ack mismatch: %', expected;
  END IF;
  expected := pg_temp.tempo_batch(rejected,'refuse');
  IF expected IS DISTINCT FROM '{"ok":true,"idempotent":false,"revision":2,"sequence":1}'::jsonb THEN
    RAISE EXCEPTION 'Refused-only batch should record its clock but no sale: %', expected;
  END IF;
  FOR item IN SELECT * FROM (VALUES
    (already_used,'mixed','fixture.genesis.a',2,1,'fixture.writer','NOT_FOUND','batch','request.refused','GUARDED_SLOT_CONFLICT'),
    (rollback_world,'mixed','fixture.genesis.a',1,0,'fixture.writer','NOT_FOUND','batch','request.refused','FIXTURE_REFUSAL_WRITE_FAILED'),
    (stale,'mixed','fixture.genesis.a',1,0,'fixture.writer','NOT_FOUND','batch','request.refused','STALE_GENESIS'),
    (stale,'mixed','fixture.genesis.b',1,0,'fixture.retired','NOT_FOUND','batch','request.refused','STALE_FENCE'),
    (stale,'mixed','fixture.genesis.b',2,0,'fixture.writer','NOT_FOUND','batch','request.refused','STALE_HEAD'),
    (stale,'mixed','fixture.genesis.b',1,0,'fixture.writer','INVALID','batch','request.refused','INVALID_GUARDED_REFUSAL'),
    (mixed,'mixed','fixture.genesis.a',1,0,'fixture.writer','FORBIDDEN','batch','request.refused','GUARDED_BATCH_CONFLICT'),
    (mixed,'mixed','fixture.genesis.a',1,0,'fixture.writer','NOT_FOUND','batch','request.changed','GUARDED_BATCH_CONFLICT'),
    (mixed,'mixed','fixture.genesis.a',2,4,'fixture.writer','NOT_FOUND','later','request.refused','GUARDED_SLOT_CONFLICT'),
    (rejected,'refuse','fixture.genesis.a',2,1,'fixture.writer','NOT_FOUND','later','request.refused','GUARDED_SLOT_CONFLICT')
  ) AS expected_failure(world, variant, genesis, rev, seq, writer, reason, suffix, request_id, error) LOOP
    err := NULL;
    BEGIN
      PERFORM pg_temp.tempo_batch(item.world,item.variant,item.genesis,item.rev,item.seq,item.writer,item.reason,item.suffix,item.request_id);
    EXCEPTION WHEN raise_exception THEN
      GET STACKED DIAGNOSTICS err = MESSAGE_TEXT;
    END;
    IF err IS DISTINCT FROM item.error THEN RAISE EXCEPTION 'Expected %, got %', item.error,err; END IF;
  END LOOP;
  result := fixture_tempo.lookup_tempo_slot(mixed,'fixture.genesis.a','fixture.buyer','ctrl.buyer','request.bought','bought','sha256:' || repeat('3',64));
  IF result->>'status' IS DISTINCT FROM 'found' OR result->'outcome'->>'request_id' IS DISTINCT FROM 'request.bought' THEN
    RAISE EXCEPTION 'Buyer receipt mismatch: %', result;
  END IF;
  result := fixture_tempo.lookup_tempo_slot(mixed,'fixture.genesis.a','player.mover','ctrl.mover','request.moved','moved','sha256:' || repeat('4',64));
  IF result->>'status' IS DISTINCT FROM 'found' OR result->'outcome'->>'request_id' IS DISTINCT FROM 'request.moved' THEN
    RAISE EXCEPTION 'Peer receipt mismatch: %', result;
  END IF;
  result := fixture_tempo.lookup_tempo_slot(mixed,'fixture.genesis.a','player.refused','ctrl.refused','request.refused','refused','sha256:' || repeat('2',64));
  IF result IS DISTINCT FROM '{"status":"refused","reason":"NOT_FOUND","revision":2,"sequence":4}'::jsonb THEN
    RAISE EXCEPTION 'Refused peer lookup mismatch: %', result;
  END IF;
  FOR item IN SELECT * FROM (VALUES
    ('fixture.genesis.b','player.refused','ctrl.refused','request.refused','refused','2'),
    ('fixture.genesis.a','player.refused','ctrl.other','request.refused','refused','2'),
    ('fixture.genesis.a','player.refused','ctrl.refused','request.wrong','refused','2'),
    ('fixture.genesis.a','player.refused','ctrl.refused','request.refused','wrong','2'),
    ('fixture.genesis.a','player.refused','ctrl.refused','request.refused','refused','5'),
    ('fixture.genesis.a','fixture.buyer','ctrl.other','request.bought','bought','3')
  ) AS hidden(genesis,actor,controller,request_id,key,digest_seed) LOOP
    result := fixture_tempo.lookup_tempo_slot(mixed,item.genesis,item.actor,item.controller,item.request_id,item.key,'sha256:' || repeat(item.digest_seed,64));
    IF result IS DISTINCT FROM '{"status":"unresolved"}'::jsonb THEN RAISE EXCEPTION 'Foreign lookup leaked'; END IF;
  END LOOP;
  RESET ROLE;

  UPDATE public.noema_world_heads SET genesis_id = 'fixture.genesis.b' WHERE world_id IN (mixed,rejected);
  SET LOCAL ROLE service_role;
  IF pg_temp.tempo_batch(mixed,'mixed','fixture.genesis.a',1,0,'fixture.writer','NOT_FOUND','batch','request.refused',true)
       IS DISTINCT FROM '{"ok":true,"idempotent":true,"revision":2,"sequence":4}'::jsonb OR
     pg_temp.tempo_batch(mixed,'mixed','fixture.genesis.a',1,0,'fixture.writer','FORBIDDEN','batch','request.refused',true)
       IS DISTINCT FROM 'null'::jsonb OR
     pg_temp.tempo_batch(stale,'mixed','fixture.genesis.a',1,0,'fixture.writer','NOT_FOUND','batch','request.refused',true)
       IS DISTINCT FROM 'null'::jsonb THEN
    RAISE EXCEPTION 'Exact read-only batch ACK proof mismatch';
  END IF;
  IF pg_temp.tempo_batch(mixed,'mixed')->'idempotent' IS DISTINCT FROM 'true'::jsonb OR
     pg_temp.tempo_batch(rejected,'refuse')->'idempotent' IS DISTINCT FROM 'true'::jsonb THEN
    RAISE EXCEPTION 'Exact mixed or refusal batch replay failed';
  END IF;
  result := fixture_tempo.lookup_tempo_slot(rejected,'fixture.genesis.a','player.refused','ctrl.refused','request.refused','refused','sha256:' || repeat('2',64));
  IF result IS DISTINCT FROM '{"status":"refused","reason":"NOT_FOUND","revision":2,"sequence":1}'::jsonb THEN
    RAISE EXCEPTION 'Historical refusal lookup lost original origin: %', result;
  END IF;
  RESET ROLE;
  IF (SELECT count(*) FROM public.noema_command_settlements WHERE world_id = mixed) <> 2 OR
     (SELECT count(*) FROM public.noema_command_settlements WHERE world_id = rejected) <> 0 OR
     (SELECT count(*) FROM fixture_tempo.refusals WHERE world_id IN (mixed,rejected)) <> 2 OR
     (SELECT count(*) FROM public.noema_settled_events WHERE world_id = rejected AND event_type = 'TRADE_ACCEPTED') <> 0 OR
     (SELECT count(*) FROM public.noema_settled_events WHERE world_id = mixed) <> 5 OR
     (SELECT count(*) FROM public.noema_settled_events WHERE world_id = rejected) <> 2 OR
     (SELECT count(*) FROM public.noema_settled_events WHERE world_id = stale) <> 1 OR
     (SELECT count(*) FROM public.noema_command_settlements WHERE world_id = rollback_world) <> 0 OR
     (SELECT count(*) FROM public.noema_settled_events WHERE world_id = rollback_world) <> 1 OR
     (SELECT count(*) FROM public.noema_canonical_settlements WHERE world_id = rollback_world) <> 1 OR
     (SELECT count(*) FROM fixture_tempo.batches WHERE world_id = rollback_world) <> 0 OR
     NOT EXISTS (SELECT 1 FROM public.noema_world_heads WHERE world_id = rollback_world AND revision = 1
       AND sequence = 0 AND state_json->>'buyer_energy' = '9') OR
     (SELECT count(*) FROM public.noema_command_settlements WHERE world_id = already_used) <> 1 OR
     NOT EXISTS (SELECT 1 FROM public.noema_world_heads WHERE world_id = rejected AND genesis_id = 'fixture.genesis.b'
       AND sequence = 1 AND revision = 2 AND state_json->>'buyer_energy' = '9') THEN
    RAISE EXCEPTION 'Replay, stale head or refusal produced an unexpected economic effect';
  END IF;
END;
$$;
DROP TRIGGER fixture_abort_refusal ON fixture_tempo.refusals;
SELECT 'TEMPO_BATCH_MATRIX_OK' AS result;
DO $$
DECLARE
  world constant text := 'test.hosted-canonical.fixture-genesis-proof-descendant';
  v_head public.noema_world_heads%ROWTYPE;
  recovered jsonb;
BEGIN
  PERFORM pg_temp.seed_purchase_world(world);
  PERFORM pg_temp.tempo_batch(world, 'mixed');
  recovered := pg_temp.tempo_batch(world,'mixed','fixture.genesis.a',1,0,'fixture.writer','NOT_FOUND','batch','request.refused',false,true);
  IF recovered->>'revision' IS DISTINCT FROM '2' OR recovered->>'sequence' IS DISTINCT FROM '4' THEN
    RAISE EXCEPTION 'Exact recovery head mismatch';
  END IF;
  SELECT * INTO STRICT v_head FROM public.noema_world_heads WHERE world_id=world;
  PERFORM public.noema_commit_canonical_settlement(
    world || '.later',world,2,'fixture.writer','fixture.genesis.a','ACTIVE','HEALTHY',
    jsonb_set(jsonb_set(v_head.state_json,'{sequence}','5'::jsonb),'{cycle}','2'::jsonb),NULL,
    'sha256:' || repeat('9',64),
    jsonb_build_array(jsonb_build_object('event_id',world || '.later.event','event_type','FIXTURE_TEMPO_BATCH_ADVANCED',
      'sequence',5,'cycle',2,'player_id','system.fixture','previous_digest',v_head.ledger_head_digest,
      'digest','sha256:' || repeat('8',64))),false
  );
  recovered := pg_temp.tempo_batch(world,'mixed','fixture.genesis.a',1,0,'fixture.writer','NOT_FOUND','batch','request.refused',false,true);
  IF recovered IS DISTINCT FROM jsonb_build_object('revision',3,'sequence',5,'state_digest','sha256:' || repeat('9',64),
    'ledger_head_digest','sha256:' || repeat('8',64)) THEN
    RAISE EXCEPTION 'Linked descendant was not proven: %', recovered;
  END IF;
  UPDATE public.noema_settled_events SET previous_digest='sha256:' || repeat('7',64) WHERE world_id=world AND sequence=5;
  IF pg_temp.tempo_batch(world,'mixed','fixture.genesis.a',1,0,'fixture.writer','NOT_FOUND','batch','request.refused',false,true)
    IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'Broken ancestry leaked a proof'; END IF;
  UPDATE public.noema_settled_events SET previous_digest=v_head.ledger_head_digest WHERE world_id=world AND sequence=5;
  UPDATE public.noema_world_heads SET genesis_id='fixture.genesis.b' WHERE world_id=world;
  IF pg_temp.tempo_batch(world,'mixed','fixture.genesis.a',1,0,'fixture.writer','NOT_FOUND','batch','request.refused',false,true)
    IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'Foreign genesis leaked an adoption proof'; END IF;
END;
$$;
SELECT 'TEMPO_BATCH_DESCENDANT_PROOF_OK' AS result;
