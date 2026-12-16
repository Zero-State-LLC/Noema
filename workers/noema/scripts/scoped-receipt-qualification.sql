-- BEGIN BASELINE
CREATE SCHEMA writer_harness;
GRANT USAGE ON SCHEMA writer_harness TO service_role;

CREATE FUNCTION writer_harness.world_id() RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT 'test.hosted-canonical.fixture-receipt-integration'::text
$$;

CREATE FUNCTION writer_harness.digest(value text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT 'sha256:' || encode(sha256(convert_to(value, 'UTF8')), 'hex')
$$;

CREATE FUNCTION writer_harness.apply(
  p_key text, p_step integer, p_previous text, p_scope boolean DEFAULT false,
  p_controller text DEFAULT 'ctrl.fixture.maker',
  p_provenance_controller text DEFAULT 'ctrl.fixture.maker'
) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  world_id constant text := writer_harness.world_id();
  genesis_id constant text := 'genesis.receipt-integration';
  actor_id constant text := 'player.fixture.maker';
  event_id text := 'event.receipt-integration.' || p_key;
  verb text := CASE WHEN p_step = 0 THEN 'WORLD_BOOTSTRAP' ELSE 'MOVE' END;
  event_type text := CASE WHEN p_step = 0 THEN 'WORLD_BOOTSTRAP' ELSE 'MOVE' END;
  room_id text := CASE WHEN p_step = 0 THEN 'room.origin' ELSE 'room.step.' || p_step END;
  payload jsonb := jsonb_build_object('room_id', room_id, 'energy_cost', CASE WHEN p_step = 0 THEN 0 ELSE 1 END);
  state text := format('{"cycle":0,"energy":%s,"room_id":%s,"sequence":%s,"world_id":%s}',
    10 - p_step, to_jsonb(room_id), p_step, to_jsonb(world_id));
  intent text := format('{"arguments":{"destination":%s},"client_action_sequence":%s,"command":%s,"protocol_version":"1"}',
    to_jsonb(room_id), p_step, to_jsonb(verb));
  event_material text := format(
    '{"cycle":0,"event_id":%s,"event_type":%s,"payload":{"energy_cost":%s,"room_id":%s},"previous_digest":%s,"sequence":%s,"world_id":%s}',
    to_jsonb(event_id), to_jsonb(event_type), CASE WHEN p_step = 0 THEN 0 ELSE 1 END, to_jsonb(room_id),
    coalesce(to_jsonb(p_previous), 'null'::jsonb), p_step, to_jsonb(world_id));
  events jsonb := jsonb_build_array(jsonb_build_object(
    'event_id', event_id, 'event_type', event_type, 'sequence', p_step, 'cycle', 0,
    'player_id', actor_id, 'controller_id', p_provenance_controller, 'session_id', 'session.fixture.maker',
    'payload', payload, 'previous_digest', p_previous, 'digest', writer_harness.digest(event_material)));
  outcome jsonb := jsonb_build_object('ok', true, 'settled', true, 'request_id', 'request.' || p_key,
    'provenance', jsonb_build_object('player_id', actor_id, 'controller_id', p_provenance_controller),
    'events', events);
BEGIN
  IF p_step = 0 THEN
    RETURN public.noema_commit_canonical_settlement('settlement.' || p_key, world_id, 0,
      'fixture.writer', genesis_id, 'ACTIVE', 'HEALTHY', state::jsonb, state,
      writer_harness.digest(state), events, true);
  END IF;

  IF p_scope THEN
    RETURN public.receipt_fixture_commit_primary('settlement.' || p_key, world_id, p_step,
      'fixture.writer', genesis_id, 'ACTIVE', 'HEALTHY', state::jsonb, state,
      writer_harness.digest(state), events, actor_id, p_key, writer_harness.digest(intent),
      outcome, false, true, true, NULL, '[]'::jsonb, p_controller);
  END IF;

  RETURN public.noema_commit_command_settlement('settlement.' || p_key, world_id, p_step,
    'fixture.writer', genesis_id, 'ACTIVE', 'HEALTHY', state::jsonb, state,
    writer_harness.digest(state), events, actor_id, p_key, writer_harness.digest(intent),
    outcome, false, true, true, NULL, '[]'::jsonb);
END
$$;

-- The hosted migration template already contains other worlds.
INSERT INTO public.noema_world_heads(world_id) VALUES ('test.hosted-canonical.receipt-integration-background');

DO $test$
DECLARE
  accepted jsonb;
  prior text;
BEGIN
  SET LOCAL ROLE service_role;
  accepted := writer_harness.apply('bootstrap', 0, NULL);
  RESET ROLE;
  IF accepted->>'revision' IS DISTINCT FROM '1' OR accepted->>'idempotent' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'Bootstrap Writer ACK wrong: %', accepted;
  END IF;
  SELECT canonical_digest INTO STRICT prior FROM public.noema_settled_events
    WHERE event_id = 'event.receipt-integration.bootstrap';
  SET LOCAL ROLE service_role;
  accepted := writer_harness.apply('unscoped', 1, prior);
  RESET ROLE;
  IF accepted->>'revision' IS DISTINCT FROM '2' OR accepted->>'idempotent' IS DISTINCT FROM 'false'
      OR (SELECT outcome->>'request_id' FROM public.noema_command_settlements
          WHERE settlement_id = 'settlement.unscoped') IS DISTINCT FROM 'request.unscoped'
      OR (SELECT state_json->>'energy' FROM public.noema_world_heads WHERE world_id = writer_harness.world_id()) IS DISTINCT FROM '9'
      OR (SELECT count(*) FROM public.noema_canonical_settlements WHERE world_id = writer_harness.world_id()) <> 2
      OR (SELECT count(*) FROM public.noema_command_settlements WHERE world_id = writer_harness.world_id()) <> 1
      OR (SELECT count(*) FROM public.noema_settled_events WHERE world_id = writer_harness.world_id()) <> 2 THEN
    RAISE EXCEPTION 'Unscoped Writer ACK/head/counts wrong: %', accepted;
  END IF;
END
$test$;
SELECT 'BASELINE: canonical bootstrap and unscoped command passed' AS witness;

-- BEGIN SCOPED
CREATE FUNCTION writer_harness.snapshot() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'head', (SELECT to_jsonb(h) FROM public.noema_world_heads AS h WHERE h.world_id = writer_harness.world_id()),
    'events', (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.sequence) FROM public.noema_settled_events AS e
      WHERE e.world_id = writer_harness.world_id()),
    'settlements', (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.revision) FROM public.noema_canonical_settlements AS s
      WHERE s.world_id = writer_harness.world_id()),
    'checkpoints', (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.revision) FROM public.noema_world_checkpoints AS c
      WHERE c.world_id = writer_harness.world_id()),
    'receipts', (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.settlement_id) FROM public.noema_command_settlements AS r
      WHERE r.world_id = writer_harness.world_id()),
    'origins', (SELECT jsonb_agg(to_jsonb(o) ORDER BY o.command_identity)
      FROM public.receipt_fixture_scope AS o
      JOIN public.noema_command_settlements AS r ON r.command_identity = o.command_identity
      WHERE r.world_id = writer_harness.world_id()))
$$;

CREATE FUNCTION writer_harness.resolve(p_key text, p_controller text DEFAULT 'ctrl.fixture.maker')
RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.receipt_fixture_resolve('test.hosted-canonical.fixture-receipt-integration',
    'genesis.receipt-integration', r.actor_id, p_controller, p_key, r.intent_digest)
  FROM public.noema_command_settlements r
  WHERE r.world_id = writer_harness.world_id() AND r.actor_id = 'player.fixture.maker' AND r.idempotency_key = p_key
$$;

CREATE FUNCTION writer_harness.reject_test_origin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.noema_command_settlements
              WHERE settlement_id = 'settlement.forced-rollback' AND command_identity = NEW.command_identity) THEN
    IF NOT EXISTS (SELECT 1 FROM public.noema_settled_events WHERE event_id = 'event.receipt-integration.forced-rollback')
        OR (SELECT state_json->>'energy' FROM public.noema_world_heads
            WHERE world_id = writer_harness.world_id()) IS DISTINCT FROM '7' THEN
      RAISE EXCEPTION 'WRITER_EFFECT_DID_NOT_PRECEDE_SCOPE_INSERT';
    END IF;
    RAISE EXCEPTION 'FIXTURE_SCOPE_WRITE_FAILURE';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER writer_harness_force_rollback BEFORE INSERT ON public.receipt_fixture_scope
  FOR EACH ROW EXECUTE FUNCTION writer_harness.reject_test_origin();

CREATE FUNCTION writer_harness.require_refusal_before_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.event_id = 'event.receipt-integration.wrong-controller' THEN
    RAISE EXCEPTION 'INVALID_CONTROLLER_REACHED_LEDGER';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER writer_harness_forbid_invalid_ledger_insert BEFORE INSERT ON public.noema_settled_events
  FOR EACH ROW EXECUTE FUNCTION writer_harness.require_refusal_before_ledger();

DO $test$
DECLARE
  before_state jsonb;
  after_state jsonb;
  accepted jsonb;
  ordinary jsonb;
  resolved jsonb;
  intent_digest text;
  legacy_prior text;
  scoped_prior text;
  next_prior text;
  rejected boolean := false;
BEGIN
  IF has_function_privilege('anon', 'public.receipt_fixture_resolve(text,text,text,text,text,text)', 'EXECUTE')
      OR has_function_privilege('authenticated', 'public.receipt_fixture_resolve(text,text,text,text,text,text)', 'EXECUTE')
      OR NOT has_function_privilege('service_role', 'public.receipt_fixture_resolve(text,text,text,text,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Unexpected receipt resolver grants';
  END IF;
  SELECT canonical_digest INTO STRICT legacy_prior FROM public.noema_settled_events
    WHERE event_id = 'event.receipt-integration.bootstrap';
  SELECT canonical_digest INTO STRICT scoped_prior FROM public.noema_settled_events
    WHERE event_id = 'event.receipt-integration.unscoped';

  before_state := writer_harness.snapshot();
  BEGIN
    SET LOCAL ROLE service_role;
    PERFORM writer_harness.apply('wrong-controller', 2, scoped_prior, true, 'ctrl.fixture.other');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'INVALID_FIXTURE_RECEIPT_SCOPE' THEN RAISE; END IF;
    rejected := true;
  END;
  RESET ROLE;
  IF NOT rejected OR writer_harness.snapshot() IS DISTINCT FROM before_state THEN
    RAISE EXCEPTION 'Mismatched Controller did not refuse before durable mutation';
  END IF;

  SET LOCAL ROLE service_role;
  accepted := writer_harness.apply('scoped', 2, scoped_prior, true);
  RESET ROLE;
  after_state := writer_harness.snapshot();
  IF accepted->>'revision' IS DISTINCT FROM '3' OR accepted->>'idempotent' IS DISTINCT FROM 'false'
      OR after_state#>>'{head,state_json,energy}' IS DISTINCT FROM '8'
      OR after_state#>>'{head,state_json,room_id}' IS DISTINCT FROM 'room.step.2'
      OR after_state#>>'{head,sequence}' IS DISTINCT FROM '2'
      OR jsonb_array_length(after_state->'events') IS DISTINCT FROM 3
      OR jsonb_array_length(after_state->'settlements') IS DISTINCT FROM 3
      OR jsonb_array_length(after_state->'receipts') IS DISTINCT FROM 2
      OR jsonb_array_length(after_state->'origins') IS DISTINCT FROM 1
      OR after_state#>>'{origins,0,genesis_id}' IS DISTINCT FROM 'genesis.receipt-integration'
      OR after_state#>>'{origins,0,controller_id}' IS DISTINCT FROM 'ctrl.fixture.maker'
      OR after_state#>>'{events,2,controller_id}' IS DISTINCT FROM 'ctrl.fixture.maker'
      OR after_state#>>'{events,2,canonical_digest}' IS DISTINCT FROM after_state#>>'{head,ledger_head_digest}' THEN
    RAISE EXCEPTION 'Scoped Writer ACK/head/receipt/origin mismatch: %', accepted;
  END IF;

  SELECT r.intent_digest INTO STRICT intent_digest FROM public.noema_command_settlements AS r
    JOIN public.receipt_fixture_scope AS o ON o.command_identity = r.command_identity
    WHERE r.settlement_id = 'settlement.scoped';
  SET LOCAL ROLE service_role;
  ordinary := public.noema_get_command_settlement('test.hosted-canonical.fixture-receipt-integration',
    'player.fixture.maker', 'scoped', intent_digest);
  resolved := public.receipt_fixture_resolve(
    'test.hosted-canonical.fixture-receipt-integration', 'genesis.receipt-integration',
    'player.fixture.maker', 'ctrl.fixture.maker', 'scoped', intent_digest);
  RESET ROLE;
  IF ordinary - 'outcome' IS DISTINCT FROM jsonb_set(accepted, '{idempotent}', 'true'::jsonb)
      OR ordinary#>>'{outcome,request_id}' IS DISTINCT FROM 'request.scoped' THEN
    RAISE EXCEPTION 'The normal canonical receipt read differs from the scoped commit ACK: %', ordinary;
  END IF;
  IF resolved IS DISTINCT FROM jsonb_build_object('status', 'COMMITTED',
      'genesis_id', 'genesis.receipt-integration', 'revision', 3, 'sequence', 2, 'outcome', ordinary->'outcome')
      OR writer_harness.resolve('scoped', 'ctrl.fixture.other') IS DISTINCT FROM '{"status":"UNRESOLVED"}'::jsonb THEN
    RAISE EXCEPTION 'Scoped receipt did not resolve exactly or leaked across Controller';
  END IF;

  rejected := false;
  BEGIN
    SET LOCAL ROLE service_role;
    PERFORM writer_harness.apply('scoped', 2, scoped_prior, true, 'ctrl.fixture.other', 'ctrl.fixture.other');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'FIXTURE_RECEIPT_SCOPE_UNRESOLVED' THEN RAISE; END IF;
    rejected := true;
  END;
  RESET ROLE;
  IF NOT rejected OR writer_harness.snapshot() IS DISTINCT FROM after_state THEN
    RAISE EXCEPTION 'Alternate Controller obtained a scoped replay or mutated durable state';
  END IF;

  SELECT canonical_digest INTO STRICT next_prior FROM public.noema_settled_events
    WHERE event_id = 'event.receipt-integration.scoped';
  before_state := after_state;
  rejected := false;
  BEGIN
    SET LOCAL ROLE service_role;
    PERFORM writer_harness.apply('forced-rollback', 3, next_prior, true);
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'FIXTURE_SCOPE_WRITE_FAILURE' THEN RAISE; END IF;
    rejected := true;
  END;
  RESET ROLE;
  IF NOT rejected OR writer_harness.snapshot() IS DISTINCT FROM before_state THEN
    RAISE EXCEPTION 'Forced origin insert failure did not roll back Writer atomically';
  END IF;

  rejected := false;
  BEGIN
    SET LOCAL ROLE service_role;
    PERFORM writer_harness.apply('unscoped', 1, legacy_prior, true);
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'FIXTURE_RECEIPT_SCOPE_UNRESOLVED' THEN RAISE; END IF;
    rejected := true;
  END;
  RESET ROLE;
  IF NOT rejected OR writer_harness.snapshot() IS DISTINCT FROM before_state THEN
    RAISE EXCEPTION 'Scoped legacy retry returned original data, added provenance, or mutated state';
  END IF;

  SET LOCAL ROLE service_role;
  accepted := writer_harness.apply('unscoped', 1, legacy_prior);
  RESET ROLE;
  IF accepted->>'idempotent' IS DISTINCT FROM 'true'
      OR accepted#>>'{outcome,request_id}' IS DISTINCT FROM 'request.unscoped'
      OR writer_harness.resolve('unscoped') IS DISTINCT FROM '{"status":"UNRESOLVED"}'::jsonb
      OR writer_harness.snapshot() IS DISTINCT FROM before_state THEN
    RAISE EXCEPTION 'Historical replay did not preserve unscoped receipt and counts: %', accepted;
  END IF;
END
$test$;
SELECT 'SCOPED: primary, refusal, rollback and legacy replay passed' AS witness;

-- BEGIN REOPEN
DO $test$
DECLARE
  before_state jsonb := writer_harness.snapshot();
  receipt jsonb := writer_harness.resolve('scoped');
  prior text;
  accepted jsonb;
BEGIN
  IF receipt->>'status' IS DISTINCT FROM 'COMMITTED'
      OR receipt->>'genesis_id' IS DISTINCT FROM 'genesis.receipt-integration'
      OR receipt->>'revision' IS DISTINCT FROM '3'
      OR receipt#>>'{outcome,request_id}' IS DISTINCT FROM 'request.scoped'
      OR writer_harness.resolve('unscoped') IS DISTINCT FROM '{"status":"UNRESOLVED"}'::jsonb THEN
    RAISE EXCEPTION 'Reopened committed scope missing or legacy provenance minted';
  END IF;
  SELECT canonical_digest INTO STRICT prior FROM public.noema_settled_events
    WHERE event_id = 'event.receipt-integration.unscoped';
  SET LOCAL ROLE service_role;
  accepted := writer_harness.apply('scoped', 2, prior, true);
  RESET ROLE;
  IF accepted->>'idempotent' IS DISTINCT FROM 'true'
      OR accepted->'outcome' IS DISTINCT FROM receipt->'outcome'
      OR writer_harness.snapshot() IS DISTINCT FROM before_state THEN
    RAISE EXCEPTION 'Reopened exact replay changed the original receipt or Writer state: %', accepted;
  END IF;
END
$test$;
SELECT 'REOPEN: exact scope and durable invariants passed' AS witness;
