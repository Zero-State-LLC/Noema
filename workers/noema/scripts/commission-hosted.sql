-- Hosted test-only adapter. Bootstrap registers a disposable world and verified
-- enrollment scope. No production migration or Gateway route calls this schema.
CREATE SCHEMA fixture_commission;
REVOKE ALL ON SCHEMA fixture_commission FROM PUBLIC;
GRANT USAGE ON SCHEMA fixture_commission TO service_role;

CREATE TABLE fixture_commission.spec_bundle (
  world_id text PRIMARY KEY CHECK (world_id ~ '^test[.]hosted-canonical[.]fixture-commission-[0-9a-f]{10}$'),
  genesis_id text NOT NULL CHECK (genesis_id <> ''),
  actor_id text NOT NULL CHECK (actor_id <> ''),
  controller_id text NOT NULL CHECK (controller_id <> ''),
  body jsonb NOT NULL
);

CREATE TABLE fixture_commission.commission_proof (
  settlement_id text PRIMARY KEY REFERENCES public.noema_canonical_settlements,
  world_id text NOT NULL REFERENCES fixture_commission.spec_bundle,
  commission_id text NOT NULL,
  intent_digest text NOT NULL,
  source_envelope jsonb NOT NULL,
  commission_record jsonb NOT NULL,
  topology_delta jsonb NOT NULL,
  replay_pair_digest text NOT NULL,
  UNIQUE (world_id, commission_id)
);

-- The supported input surface is the pinned fixture and the tested Worker
-- state's canonical JSON. Refuse any pre-head where this serializer differs
-- from the actual Worker digest rather than treating it as general JCS.
CREATE FUNCTION fixture_commission.canonical(p_value jsonb) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  SELECT CASE jsonb_typeof(p_value)
    WHEN 'object' THEN (
      SELECT '{' || coalesce(string_agg(to_jsonb(key)::text || ':' ||
        fixture_commission.canonical(value), ',' ORDER BY key COLLATE "C"), '') || '}'
        FROM jsonb_each(p_value)
    )
    WHEN 'array' THEN (
      SELECT '[' || coalesce(string_agg(fixture_commission.canonical(value), ',' ORDER BY ord), '') || ']'
        FROM jsonb_array_elements(p_value) WITH ORDINALITY AS elements(value, ord)
    )
    WHEN 'number' THEN trim_scale((p_value::text)::numeric)::text
    ELSE p_value::text
  END
$$;

CREATE FUNCTION fixture_commission.digest(p_value jsonb) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  SELECT 'sha256:' || encode(sha256(convert_to(fixture_commission.canonical(p_value), 'UTF8')), 'hex')
$$;

-- This fixture accepts a plain 16-slot hold. Carried equipment or open
-- personal offers require accounting beyond this isolated reducer.
CREATE FUNCTION fixture_commission.ferrous_lots_available(p_state jsonb, p_actor text) RETURNS integer
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  player jsonb := p_state->'players'->p_actor;
  lots jsonb := coalesce(player->'material_lots', '[]'::jsonb);
  items jsonb := coalesce(p_state->'items', '{}'::jsonb);
  trades jsonb := coalesce(p_state->'trades', '{}'::jsonb);
  hold_capacity constant integer := 16;
  storage_text text := player #>> '{budgets,storage}';
  total integer := 0;
  available integer := 0;
  lot jsonb;
  quantity integer;
  bucket text;
  seen text[] := ARRAY[]::text[];
  origin text;
BEGIN
  IF jsonb_typeof(player) IS DISTINCT FROM 'object'
      OR jsonb_typeof(player #> '{budgets,storage}') IS DISTINCT FROM 'number'
      OR NOT coalesce(storage_text ~ '^(0|[1-9]|1[0-6])$', false)
      OR jsonb_typeof(lots) IS DISTINCT FROM 'array'
      OR jsonb_typeof(items) IS DISTINCT FROM 'object'
      OR jsonb_typeof(trades) IS DISTINCT FROM 'object'
      OR jsonb_typeof(p_state->'rooms') IS DISTINCT FROM 'object' THEN
    RETURN NULL;
  END IF;
  IF jsonb_array_length(lots) > 9
      OR EXISTS (
        SELECT 1 FROM jsonb_each(items) AS item(id, body)
        WHERE body #>> '{location,container_entity_id}' = p_actor
      )
      OR EXISTS (
        SELECT 1 FROM jsonb_each(trades) AS trade(id, body)
        WHERE body->>'status' = 'OPEN' AND body->>'proposer_id' = p_actor
          AND nullif(body->>'acting_for', '') IS NULL
      ) THEN
    RETURN NULL;
  END IF;

  FOR lot IN SELECT value FROM jsonb_array_elements(lots) LOOP
    IF jsonb_typeof(lot) IS DISTINCT FROM 'object'
        OR NOT coalesce(lot->>'material' IN ('FERROUS_ORE', 'SILICA_CELL', 'SALVAGE_COMPOSITE'), false)
        OR NOT coalesce(lot->>'grade' IN ('WORN', 'SOUND', 'REFINED'), false)
        OR jsonb_typeof(lot->'amount') IS DISTINCT FROM 'number'
        OR NOT coalesce(lot->>'amount' ~ '^([1-9]|1[0-6])$', false)
        OR lot - ARRAY['material', 'grade', 'amount', 'origin_room_id'] <> '{}'::jsonb THEN
      RETURN NULL;
    END IF;
    origin := lot->>'origin_room_id';
    IF lot ? 'origin_room_id' AND (
        jsonb_typeof(lot->'origin_room_id') IS DISTINCT FROM 'string'
        OR NOT coalesce(origin ~ '^[A-Za-z0-9_.:-]{1,128}$', false)) THEN
      RETURN NULL;
    END IF;
    quantity := (lot->>'amount')::integer;
    bucket := (lot->>'material') || ':' || (lot->>'grade');
    IF bucket = ANY(seen) THEN RETURN NULL; END IF;
    seen := array_append(seen, bucket);
    total := total + quantity;
    IF bucket = 'FERROUS_ORE:REFINED' THEN
      IF origin IS NULL OR p_state->'rooms'->origin->>'room_id' IS DISTINCT FROM origin THEN
        RETURN NULL;
      END IF;
      available := quantity;
    END IF;
  END LOOP;

  -- A WAIT can leave raw material counts stale. No borrowing or retyping.
  IF total IS DISTINCT FROM hold_capacity - storage_text::integer THEN RETURN NULL; END IF;
  RETURN available;
END;
$$;

CREATE FUNCTION fixture_commission.ferrous_reservation_valid(
  p_reservation jsonb, p_owner text, p_cost_digest text, p_consumed boolean
) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_source jsonb;
  v_lot jsonb;
  v_origin text;
BEGIN
  IF jsonb_typeof(p_reservation) IS DISTINCT FROM 'object' OR nullif(p_owner, '') IS NULL
      OR NOT coalesce(p_cost_digest ~ '^sha256:[a-f0-9]{64}$', false) OR p_consumed IS NULL THEN
    RETURN false;
  END IF;
  v_source := p_reservation->'source_lots';
  IF jsonb_typeof(v_source) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(v_source) <> 1 THEN RETURN false; END IF;
  v_lot := v_source->0;
  v_origin := v_lot->>'origin_room_id';
  IF NOT coalesce(v_origin ~ '^[A-Za-z0-9_.:-]{1,128}$', false)
      OR v_lot IS DISTINCT FROM jsonb_build_object(
        'material', 'FERROUS_ORE', 'grade', 'REFINED', 'amount', 2, 'origin_room_id', v_origin) THEN
    RETURN false;
  END IF;
  RETURN p_reservation IS NOT DISTINCT FROM jsonb_build_object(
    'resource_id', 'resource.ferrous_ore.refined', 'material', 'FERROUS_ORE', 'grade', 'REFINED',
    'cost_profile_digest', p_cost_digest, 'source_owner_player_id', p_owner, 'source_lots', v_source,
    'escrow_lots', CASE WHEN p_consumed THEN '[]'::jsonb ELSE v_source END,
    'reserved', 2, 'consumed', CASE WHEN p_consumed THEN 2 ELSE 0 END,
    'released', 0, 'remaining', CASE WHEN p_consumed THEN 0 ELSE 2 END);
END;
$$;

REVOKE ALL ON FUNCTION fixture_commission.ferrous_lots_available(jsonb,text),
  fixture_commission.ferrous_reservation_valid(jsonb,text,text,boolean)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION fixture_commission.intent(
  p_world text, p_genesis text, p_revision bigint, p_sequence integer,
  p_project_revision integer, p_topology_revision integer,
  p_actor text, p_controller text, p_key text
) RETURNS text
LANGUAGE sql STABLE STRICT SET search_path = pg_catalog AS $$
  SELECT fixture_commission.digest(jsonb_build_array(
    'fixture_commission/hosted-ferrous-refined/v1', p_world, p_genesis, p_revision, p_sequence,
    p_project_revision, p_topology_revision, p_actor, p_controller, p_key,
    fixture_commission.digest(scoped.body)))
  FROM fixture_commission.spec_bundle scoped
  WHERE scoped.world_id = p_world AND scoped.genesis_id = p_genesis
    AND scoped.actor_id = p_actor AND scoped.controller_id = p_controller
    AND length(p_key) BETWEEN 1 AND 200
    AND fixture_commission.digest(scoped.body) =
      'sha256:ad809256b8af560dd5ad5075182150ca4102057f3ba7f0d4f4dbf5fd3667cb19'
$$;

CREATE FUNCTION fixture_commission.read_one(
  p_world text, p_genesis text, p_revision bigint, p_sequence integer,
  p_project_revision integer, p_topology_revision integer,
  p_actor text, p_controller text, p_key text
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_digest text := fixture_commission.intent(p_world, p_genesis, p_revision, p_sequence,
    p_project_revision, p_topology_revision, p_actor, p_controller, p_key);
  v_ack jsonb;
BEGIN
  IF v_digest IS NULL THEN RETURN 'null'::jsonb; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM fixture_commission.commission_proof
    WHERE world_id = p_world AND settlement_id = p_world || '.commission.' || substr(v_digest, 8)
      AND intent_digest = v_digest
  ) THEN RETURN 'null'::jsonb; END IF;
  v_ack := public.noema_get_command_settlement(p_world, p_actor, p_key, v_digest);
  IF v_ack IS NULL THEN RETURN 'null'::jsonb; END IF;
  RETURN v_ack;
END;
$$;

CREATE FUNCTION fixture_commission.commit_one(
  p_world text, p_genesis text, p_revision bigint, p_sequence integer,
  p_project_revision integer, p_topology_revision integer,
  p_actor text, p_controller text, p_key text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_head public.noema_world_heads%ROWTYPE;
  v_bundle jsonb;
  v_project_id constant text := 'project.test.1';
  v_parent_id constant text := 'room.origin';
  v_annex_id constant text := 'room.annex.1';
  v_exit_id constant text := 'edge.origin.annex';
  v_return_exit_id constant text := 'edge.annex.origin';
  v_player jsonb;
  v_project jsonb;
  v_fixture_reservation jsonb;
  v_parent jsonb;
  v_topology jsonb;
  v_delta jsonb;
  v_candidate jsonb;
  v_section text;
  v_id_key text;
  v_key text;
  v_index jsonb;
  v_records jsonb;
  v_record jsonb;
  v_event jsonb;
  v_next jsonb;
  v_settlement text;
  v_ack jsonb;
  v_outcome jsonb;
  v_digest text;
BEGIN
  -- Same lock as the real command Writer. Hold it through the sidecar insert.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_world, 713249));
  v_digest := fixture_commission.intent(p_world, p_genesis, p_revision, p_sequence,
    p_project_revision, p_topology_revision, p_actor, p_controller, p_key);
  IF v_digest IS NULL THEN RAISE EXCEPTION 'INVALID_COMMISSION_SCOPE'; END IF;
  v_settlement := p_world || '.commission.' || substr(v_digest, 8);

  -- Check exact command receipt first, so replay remains valid after head
  -- advancement and cannot re-apply topology.
  v_ack := public.noema_get_command_settlement(p_world, p_actor, p_key, v_digest);
  IF v_ack IS DISTINCT FROM 'null'::jsonb THEN
    IF NOT EXISTS (SELECT 1 FROM fixture_commission.commission_proof
      WHERE settlement_id = v_settlement AND world_id = p_world AND intent_digest = v_digest) THEN
      RAISE EXCEPTION 'MISSING_COMMISSION_PROOF';
    END IF;
    RETURN v_ack;
  END IF;

  SELECT body INTO STRICT v_bundle FROM fixture_commission.spec_bundle WHERE world_id = p_world;
  v_delta := v_bundle->'topology_delta';
  v_record := v_bundle->'commission_record';
  SELECT * INTO v_head FROM public.noema_world_heads WHERE world_id = p_world FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'MISSING_CANONICAL_HEAD'; END IF;
  IF v_head.genesis_id IS DISTINCT FROM p_genesis THEN RAISE EXCEPTION 'STALE_GENESIS'; END IF;
  IF v_head.revision IS DISTINCT FROM p_revision OR v_head.sequence IS DISTINCT FROM p_sequence
      OR v_head.checkpoint_revision IS DISTINCT FROM v_head.revision
      OR v_head.status IS DISTINCT FROM 'ACTIVE' OR v_head.settlement_health IS DISTINCT FROM 'HEALTHY'
      OR v_head.state_json->>'world_id' IS DISTINCT FROM p_world
      OR v_head.state_json->>'sequence' IS DISTINCT FROM v_head.sequence::text
      OR v_head.state_json->>'cycle' IS DISTINCT FROM v_head.cycle::text THEN
    RAISE EXCEPTION 'STALE_CANONICAL_HEAD';
  END IF;
  IF v_head.state_digest IS DISTINCT FROM fixture_commission.digest(v_head.state_json)
      OR (v_head.canonical_state_json IS NOT NULL
          AND v_head.canonical_state_json IS DISTINCT FROM fixture_commission.canonical(v_head.state_json)) THEN
    RAISE EXCEPTION 'UNSUPPORTED_FIXTURE_STATE_ENCODING';
  END IF;

  v_player := v_head.state_json->'players'->p_actor;
  IF v_player->'entered' IS DISTINCT FROM 'true'::jsonb
      OR coalesce(nullif(v_player->>'lifecycle_status', ''), 'ACTIVE') IS DISTINCT FROM 'ACTIVE' THEN
    RAISE EXCEPTION 'RESIDENT_NOT_ACTIVE';
  END IF;
  v_project := v_head.state_json->'projects'->v_project_id;
  v_fixture_reservation := v_project #> '{reservations,reservation.annex.ferrous}';
  IF v_project->>'project_id' IS DISTINCT FROM v_project_id
      OR v_project->>'world_id' IS DISTINCT FROM p_world
      OR v_project->>'owner_player_id' IS DISTINCT FROM p_actor
      OR v_project->>'parent_area_id' IS DISTINCT FROM 'area.origin'
      OR v_project->>'cost_profile_id' IS DISTINCT FROM v_bundle #>> '{project,cost_profile_id}'
      OR v_project->>'cost_profile_digest' IS DISTINCT FROM v_bundle #>> '{project,cost_profile_digest}'
      OR v_project->>'state' IS DISTINCT FROM 'VALIDATING'
      OR v_project->>'revision' IS DISTINCT FROM p_project_revision::text
      OR v_project #>> '{tasks,task.annex.assemble,state}' IS DISTINCT FROM 'COMPLETED'
      OR v_project #>> '{validation,result}' IS DISTINCT FROM 'PASSED'
      OR v_project #>> '{validation,topology_revision}' IS DISTINCT FROM p_topology_revision::text
      OR v_project #>> '{validation,completion_event_id}'
        IS DISTINCT FROM v_project #>> '{tasks,task.annex.assemble,last_event_id}'
      OR NOT EXISTS (
        SELECT 1 FROM public.noema_settled_events
        WHERE world_id = p_world AND player_id = p_actor
          AND event_id = v_project #>> '{validation,event_id}'
          AND payload->>'operation' = 'PROJECT_VALIDATE'
          AND payload->>'project_id' = v_project_id
          AND payload->>'project_revision' = p_project_revision::text
          AND payload->>'topology_revision' = p_topology_revision::text
      )
      OR NOT fixture_commission.ferrous_reservation_valid(
        v_fixture_reservation, p_actor, v_project->>'cost_profile_digest', true) THEN
    RAISE EXCEPTION 'STALE_PROJECT';
  END IF;
  IF v_head.state_json->>'topology_revision' IS DISTINCT FROM p_topology_revision::text
      OR v_delta->>'base_topology_revision' IS DISTINCT FROM p_topology_revision::text THEN
    RAISE EXCEPTION 'STALE_TOPOLOGY';
  END IF;

  v_parent := v_head.state_json->'rooms'->v_parent_id;
  IF v_parent->>'room_id' IS DISTINCT FROM v_parent_id
      OR jsonb_typeof(v_parent->'exits') IS DISTINCT FROM 'array'
      OR coalesce(v_parent->'hidden' = 'true'::jsonb, false)
      OR (v_head.state_json->'rooms') ? v_annex_id
      OR EXISTS (
        SELECT 1 FROM jsonb_each(v_head.state_json->'rooms') AS room(id, data)
        CROSS JOIN LATERAL jsonb_array_elements(room.data->'exits') AS route(exit)
        WHERE route.exit->>'exit_id' IN (v_exit_id, v_return_exit_id)
      ) THEN
    RAISE EXCEPTION 'INVALID_COMMISSION_ROOM_MAPPING';
  END IF;
  v_parent := jsonb_set(v_parent, '{exits}', (v_parent->'exits') || jsonb_build_array(
    jsonb_build_object('direction', 'east', 'exit_id', v_exit_id, 'to_room_id', v_annex_id)));

  v_topology := coalesce(v_head.state_json->'topology', '{}'::jsonb);
  v_records := coalesce(v_head.state_json->'commission_records', '{}'::jsonb);
  IF jsonb_typeof(v_topology) IS DISTINCT FROM 'object' OR jsonb_typeof(v_records) IS DISTINCT FROM 'object'
      OR v_records ? (v_record->>'commission_id') THEN
    RAISE EXCEPTION 'INVALID_COMMISSION_TOPOLOGY';
  END IF;
  -- Preserve all unrelated map keys and values. The anchor may have an
  -- existing mapping, which is kept if it already maps to the same room.
  FOR v_section, v_id_key IN SELECT * FROM (VALUES
      ('areas', 'area_id'), ('ports', 'port_id'), ('edges', 'edge_id'),
      ('facilities', 'facility_id'), ('area_room_mappings', 'area_id'), ('edge_exit_mappings', 'edge_id')
    ) AS section(name, id_key)
  LOOP
    v_index := coalesce(v_topology->v_section, '{}'::jsonb);
    IF jsonb_typeof(v_index) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_COMMISSION_TOPOLOGY'; END IF;
    FOR v_candidate IN SELECT value FROM jsonb_array_elements(v_delta->v_section)
    LOOP
      v_key := v_candidate->>v_id_key;
      IF v_index ? v_key THEN
        IF v_section = 'area_room_mappings' AND v_key = 'area.origin'
            AND v_index->v_key->>'room_id' = v_parent_id
            AND v_index->v_key->>'world_id' = p_world THEN
          CONTINUE;
        END IF;
        RAISE EXCEPTION 'COMMISSION_TOPOLOGY_ID_COLLISION';
      END IF;
      IF v_candidate ? 'world_id' THEN
        v_candidate := jsonb_set(v_candidate, '{world_id}', to_jsonb(p_world));
      END IF;
      v_index := jsonb_set(v_index, ARRAY[v_key], v_candidate);
    END LOOP;
    v_topology := jsonb_set(v_topology, ARRAY[v_section], v_index);
  END LOOP;

  v_event := jsonb_build_object(
    'event_id', p_world || '.fixture-annex-created', 'event_type', 'ENTITY_CREATE',
    'world_id', p_world, 'cycle', v_head.cycle, 'sequence', p_sequence + 1,
    'previous_digest', v_head.ledger_head_digest,
    'payload', jsonb_build_object(
      'entity_id', v_bundle #>> '{facility,facility_id}', 'entity_type', 'INFRASTRUCTURE',
      'owner_id', p_actor, 'location', v_annex_id, 'room_id', v_annex_id,
      'label', 'Fixture annex shell', 'properties', jsonb_build_object('infra_type', 'archive'),
      'state', jsonb_build_object('condition', 100, 'steward_id', p_actor)));
  v_event := v_event || jsonb_build_object(
    'digest', fixture_commission.digest(v_event), 'player_id', p_actor, 'controller_id', p_controller);

  v_next := v_head.state_json || jsonb_build_object(
    'sequence', p_sequence + 1, 'topology_revision', p_topology_revision + 1, 'topology', v_topology);
  v_next := jsonb_set(v_next, ARRAY['projects', v_project_id], v_project || jsonb_build_object(
    'state', 'COMMISSIONED', 'revision', p_project_revision + 1, 'updated_cycle', v_head.cycle));
  v_next := jsonb_set(v_next, ARRAY['rooms', v_parent_id], v_parent);
  v_next := jsonb_set(v_next, ARRAY['rooms', v_annex_id], jsonb_build_object(
    'room_id', v_annex_id, 'name', 'Research Annex', 'description', 'A commissioned annex shell.',
    'entities', jsonb_build_array(), 'exits', jsonb_build_array(
      jsonb_build_object('direction', 'west', 'exit_id', v_return_exit_id, 'to_room_id', v_parent_id))));
  v_next := jsonb_set(v_next, '{commission_records}', v_records || jsonb_build_object(
    v_record->>'commission_id', jsonb_build_object(
      'commission_id', v_record->>'commission_id', 'world_id', p_world,
      'project_id', v_project_id, 'project_revision', p_project_revision + 1,
      'topology_revision', p_topology_revision + 1, 'legacy_event_id', v_event->>'event_id',
      'source_event_id', v_bundle #>> '{event,event_id}', 'source_event_digest', v_bundle #>> '{event,digest}')));

  v_outcome := jsonb_build_object('ok', true, 'event_id', v_event->>'event_id',
    'commission_id', v_record->>'commission_id');
  v_ack := public.noema_commit_command_settlement(
    v_settlement, p_world, p_revision, v_head.writer_generation, p_genesis, 'ACTIVE', 'HEALTHY',
    v_next, fixture_commission.canonical(v_next), fixture_commission.digest(v_next),
    jsonb_build_array(v_event), p_actor, p_key, v_digest, v_outcome,
    p_allow_bootstrap := false, p_force_checkpoint := true, p_is_checkpoint := true);
  IF v_ack->'idempotent' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'UNEXPECTED_WRITER_ACK'; END IF;

  INSERT INTO fixture_commission.commission_proof VALUES (
    v_settlement, p_world, v_record->>'commission_id', v_digest, v_bundle->'event', v_record, v_delta,
    fixture_commission.digest(jsonb_build_object('event', v_bundle->'event', 'topology_delta', v_delta)));
  RETURN v_ack || jsonb_build_object('outcome', v_outcome);
END;
$$;

REVOKE ALL ON FUNCTION fixture_commission.canonical(jsonb), fixture_commission.digest(jsonb),
  fixture_commission.intent(text,text,bigint,integer,integer,integer,text,text,text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION fixture_commission.commit_one(text,text,bigint,integer,integer,integer,text,text,text),
  fixture_commission.read_one(text,text,bigint,integer,integer,integer,text,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fixture_commission.commit_one(text,text,bigint,integer,integer,integer,text,text,text),
  fixture_commission.read_one(text,text,bigint,integer,integer,integer,text,text,text)
  TO service_role;
