DO $$
DECLARE
  good_world constant text := 'test.hosted-canonical.fixture-genesis-good';
  stale_world constant text := 'test.hosted-canonical.fixture-genesis-stale';
  baseline_world constant text := 'test.hosted-canonical.fixture-genesis-baseline';
  absent_world constant text := 'test.hosted-canonical.fixture-genesis-absent';
  signature constant text := 'fixture_purchase.commit_guarded(text,text,bigint,integer,text,text,jsonb,text,text,jsonb,text,text,text,jsonb)';
  expected jsonb;
  replay jsonb;
  failure text;
  item record;
BEGIN
  IF has_function_privilege('anon',signature,'EXECUTE') OR
     has_function_privilege('authenticated',signature,'EXECUTE') OR
     NOT has_function_privilege('service_role',signature,'EXECUTE') THEN
    RAISE EXCEPTION 'Wrong fixture grants';
  END IF;
  PERFORM pg_temp.seed_purchase_world(good_world);
  PERFORM pg_temp.seed_purchase_world(stale_world);
  PERFORM pg_temp.seed_purchase_world(baseline_world);
  -- This isolated fixture models head replacement with reused numeric coordinates.
  UPDATE public.noema_world_heads SET genesis_id = 'fixture.genesis.b'
    WHERE world_id IN (stale_world,baseline_world);

  SET LOCAL ROLE service_role;
  expected := pg_temp.purchase(good_world,'tagged','fixture.genesis.a');
  IF expected IS DISTINCT FROM '{"ok":true,"idempotent":false,"revision":2,"sequence":3}'::jsonb THEN
    RAISE EXCEPTION 'Fresh settlement differs: %', expected;
  END IF;
  PERFORM pg_temp.purchase(baseline_world,'control','fixture.genesis.a',1,0,'valid',false);
  FOR item IN SELECT * FROM (VALUES
    (stale_world,'old','fixture.genesis.a',1,0,'valid','STALE_GENESIS'),
    (absent_world,'empty','fixture.genesis.a',0,0,'valid','MISSING_CANONICAL_HEAD'),
    (good_world,'wrong-seq','fixture.genesis.a',2,0,'valid','STALE_HEAD'),
    (good_world,'wrong-rev','fixture.genesis.a',1,3,'valid','STALE_HEAD'),
    (good_world,'no-genesis',NULL,2,3,'valid','INVALID_GUARDED_PURCHASE'),
    (good_world,'tagged','fixture.genesis.a',1,0,'changed','IDEMPOTENCY_CONFLICT'),
    (good_world,'tagged','fixture.genesis.b',1,0,'valid','GUARDED_ORIGIN_CONFLICT'),
    (good_world,'tagged','fixture.genesis.a',1,1,'valid','GUARDED_ORIGIN_CONFLICT'),
    (baseline_world,'control','fixture.genesis.a',1,0,'valid','GUARDED_ORIGIN_CONFLICT')
  ) AS controls(world,key,genesis,rev,seq,intent,expected_failure) LOOP
    failure := NULL;
    BEGIN
      PERFORM pg_temp.purchase(item.world,item.key,item.genesis,item.rev,item.seq,item.intent);
    EXCEPTION WHEN raise_exception THEN
      GET STACKED DIAGNOSTICS failure = MESSAGE_TEXT;
    END;
    IF failure IS DISTINCT FROM item.expected_failure THEN
      RAISE EXCEPTION 'Wrong refusal for %, wanted %, got %', item.key,item.expected_failure,failure;
    END IF;
  END LOOP;
  RESET ROLE;

  IF EXISTS (SELECT 1 FROM public.noema_command_settlements WHERE world_id = stale_world) OR
     EXISTS (SELECT 1 FROM public.noema_canonical_settlements WHERE world_id = stale_world AND revision > 1) OR
     EXISTS (SELECT 1 FROM public.noema_settled_events WHERE world_id = stale_world AND sequence > 0) OR
     NOT EXISTS (SELECT 1 FROM public.noema_world_heads WHERE world_id = stale_world AND revision = 1
       AND sequence = 0 AND genesis_id = 'fixture.genesis.b' AND state_json->>'buyer_energy' = '9') THEN
    RAISE EXCEPTION 'Stale candidate changed the canonical world';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.noema_world_heads WHERE world_id = baseline_world AND revision = 2
    AND sequence = 3 AND genesis_id = 'fixture.genesis.a' AND state_json->>'buyer_energy' = '8') THEN
    RAISE EXCEPTION 'Legacy control did not commit against the coordinate alias';
  END IF;

  -- Origin remains attached to the durable receipt after fixture head replacement.
  UPDATE public.noema_world_heads SET genesis_id = 'fixture.genesis.b' WHERE world_id = good_world;
  SET LOCAL ROLE service_role;
  replay := pg_temp.purchase(good_world,'tagged','fixture.genesis.a');
  IF replay->'idempotent' IS DISTINCT FROM 'true'::jsonb OR
     replay->'revision' IS DISTINCT FROM '2'::jsonb OR
     replay->'sequence' IS DISTINCT FROM '3'::jsonb OR
     replay->'outcome'->>'request_id' IS DISTINCT FROM 'tagged' THEN
    RAISE EXCEPTION 'Exact historical origin could not replay: %', replay;
  END IF;
  RESET ROLE;
  IF (SELECT count(*) FROM fixture_purchase.origins) <> 1 OR
     (SELECT count(*) FROM public.noema_command_settlements WHERE world_id = good_world) <> 1 OR
     (SELECT count(*) FROM public.noema_settled_events WHERE world_id = good_world) <> 4 OR
     (SELECT count(*) FROM public.noema_canonical_settlements WHERE world_id = good_world) <> 2 OR
     NOT EXISTS (SELECT 1 FROM public.noema_world_heads WHERE world_id = good_world AND revision = 2
       AND sequence = 3 AND genesis_id = 'fixture.genesis.b' AND state_json->>'buyer_energy' = '8') THEN
    RAISE EXCEPTION 'Unexpected receipt, ledger or canonical head after exact replay';
  END IF;
END;
$$;
SELECT 'GENESIS_GUARD_OK' AS result;
