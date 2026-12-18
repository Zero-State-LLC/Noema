-- Disposable service-only lifecycle for the hosted annex qualification.
-- Install after commission-hosted.sql. Bootstrap registers both resident
-- bindings after enrollment; no client payload supplies authority.
CREATE TABLE fixture_commission.lifecycle_scope (
  world_id text PRIMARY KEY REFERENCES fixture_commission.spec_bundle,
  owner_actor_id text NOT NULL CHECK (owner_actor_id <> ''),
  owner_controller_id text NOT NULL CHECK (owner_controller_id <> ''),
  collaborator_actor_id text NOT NULL CHECK (collaborator_actor_id <> owner_actor_id AND collaborator_actor_id <> ''),
  collaborator_controller_id text NOT NULL CHECK (
    collaborator_controller_id <> owner_controller_id AND collaborator_controller_id <> '')
);

CREATE TABLE fixture_commission.recovery_scope (
  world_id text PRIMARY KEY REFERENCES fixture_commission.lifecycle_scope,
  standby_actor_id text NOT NULL CHECK (standby_actor_id <> ''),
  standby_controller_id text NOT NULL CHECK (standby_controller_id <> ''),
  lease_duration_cycles integer CHECK (lease_duration_cycles BETWEEN 2 AND 4)
);

-- The scope participates in receipt identity. Once admitted for this fixture
-- world it is immutable for the lifetime of that world's receipts.
CREATE FUNCTION fixture_commission.reject_recovery_scope_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_ANNEX_RECOVERY_SCOPE';
END;
$$;
CREATE TRIGGER immutable_annex_recovery_scope BEFORE UPDATE OR DELETE ON fixture_commission.recovery_scope
FOR EACH ROW EXECUTE FUNCTION fixture_commission.reject_recovery_scope_change();

CREATE FUNCTION fixture_commission.reject_late_recovery_scope()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.world_id, 713249));
  IF EXISTS (
    SELECT 1 FROM public.noema_command_settlements r
    WHERE r.world_id = NEW.world_id
      AND starts_with(r.settlement_id, NEW.world_id || '.annex-lifecycle.')
  ) OR EXISTS (
    SELECT 1 FROM public.noema_settled_events e
    WHERE e.world_id = NEW.world_id AND e.event_type = 'FIXTURE_ANNEX_LIFECYCLE'
  ) THEN
    RAISE EXCEPTION 'ANNEX_RECOVERY_SCOPE_MUST_PRECEDE_LIFECYCLE';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER early_annex_recovery_scope BEFORE INSERT ON fixture_commission.recovery_scope
FOR EACH ROW EXECUTE FUNCTION fixture_commission.reject_late_recovery_scope();

CREATE FUNCTION fixture_commission.reject_sealed_lease_base_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(OLD.world_id, 713249));
  IF EXISTS (
    SELECT 1 FROM fixture_commission.recovery_scope r
    WHERE r.world_id = OLD.world_id AND r.lease_duration_cycles IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'IMMUTABLE_ANNEX_LEASE_BASE_SCOPE';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER sealed_annex_lease_bundle BEFORE UPDATE OR DELETE ON fixture_commission.spec_bundle
FOR EACH ROW EXECUTE FUNCTION fixture_commission.reject_sealed_lease_base_change();
CREATE TRIGGER sealed_annex_lease_collaborators BEFORE UPDATE OR DELETE ON fixture_commission.lifecycle_scope
FOR EACH ROW EXECUTE FUNCTION fixture_commission.reject_sealed_lease_base_change();

-- Silence alone is not failure evidence. This fixture admits one retained
-- signed departure after the original assignee actually started this task.
CREATE FUNCTION fixture_commission.annex_task_departure(
  p_world text, p_state jsonb, p_task jsonb, p_actor text, p_controller text, p_sequence integer
) RETURNS jsonb LANGUAGE sql STABLE STRICT SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('event_id', departed.event_id, 'sequence', departed.sequence,
    'progress_event_id', progress.event_id)
  FROM public.noema_settled_events progress
  CROSS JOIN LATERAL (
    SELECT e.* FROM public.noema_settled_events e
    WHERE e.world_id = p_world AND e.player_id = p_actor
      AND e.sequence > progress.sequence AND e.sequence <= p_sequence
      AND e.event_type IN ('AGENT_LEFT_WORLD','AGENT_ENTERED_WORLD')
    ORDER BY e.sequence DESC LIMIT 1
  ) departed
  JOIN public.noema_command_settlements r ON r.settlement_id = departed.settlement_id
  WHERE p_state #> ARRAY['players',p_actor,'entered'] = 'false'::jsonb
    AND p_task->>'assignee_player_id' = p_actor AND p_task->>'state' = 'IN_PROGRESS'
    AND NOT (p_task ? 'recovery')
    AND progress.world_id = p_world AND progress.player_id = p_actor
    AND progress.controller_id = p_controller AND progress.event_id = p_task->>'last_event_id'
    AND progress.event_type = 'FIXTURE_ANNEX_LIFECYCLE'
    AND progress.payload->>'operation' = 'TASK_PROGRESS'
    AND progress.payload->>'project_id' = 'project.test.1'
    AND departed.event_type = 'AGENT_LEFT_WORLD' AND departed.controller_id = p_controller
    AND departed.payload->>'player_id' = p_actor
    AND r.world_id = p_world AND r.actor_id = p_actor AND r.outcome->'ok' = 'true'::jsonb
    AND r.outcome #>> '{provenance,player_id}' = p_actor
    AND r.outcome #>> '{provenance,controller_id}' = p_controller
    AND r.outcome #> '{observation,in_world}' = 'false'::jsonb
    AND r.outcome->'events' @> jsonb_build_array(jsonb_build_object('event_id', departed.event_id,
      'event_type','AGENT_LEFT_WORLD','sequence',departed.sequence));
$$;

-- The only supported clock here is the legacy committed WAIT cycle. Require a
-- real Writer event and receipt for the exact boundary, not just a checkpoint's
-- claimed cycle, time elapsed, an expired credential, or missing messages.
CREATE FUNCTION fixture_commission.annex_task_lease_expiry(
  p_world text, p_task jsonb, p_actor text, p_controller text, p_sequence integer, p_cycle integer
) RETURNS jsonb LANGUAGE sql STABLE STRICT SET search_path = pg_catalog AS $$
  WITH lease AS (
    SELECT p_task->'execution_lease' AS body
    WHERE p_task->>'assignee_player_id' = p_actor AND p_task->>'state' = 'IN_PROGRESS'
      AND NOT (p_task ? 'recovery')
  )
  SELECT jsonb_build_object('event_id', boundary.event_id, 'sequence', boundary.sequence,
    'lease_event_id', grant_event.event_id, 'expiry_cycle', lease.body->'expires_cycle')
  FROM lease
  JOIN public.noema_settled_events grant_event ON grant_event.world_id = p_world
    AND grant_event.event_id = lease.body->>'grant_event_id'
    AND grant_event.cycle::text = lease.body->>'granted_cycle'
    AND grant_event.player_id = p_actor AND grant_event.controller_id = p_controller
    AND grant_event.event_type = 'FIXTURE_ANNEX_LIFECYCLE'
    AND grant_event.payload->>'operation' IN ('TASK_PROGRESS','TASK_RENEW')
    AND grant_event.payload->>'project_id' = 'project.test.1'
    AND grant_event.payload->'execution_lease' = lease.body
  JOIN public.noema_settled_events boundary ON boundary.world_id = p_world
    AND boundary.cycle::text = lease.body->>'expires_cycle'
    AND boundary.cycle <= p_cycle AND boundary.sequence <= p_sequence AND boundary.sequence > grant_event.sequence
    AND boundary.event_type = 'WAIT' AND boundary.payload->'cycle_committed' = 'true'::jsonb
    AND boundary.payload->>'world_cycle' = boundary.cycle::text
    AND boundary.payload->>'player_id' = boundary.player_id
  JOIN public.noema_command_settlements receipt ON receipt.settlement_id = boundary.settlement_id
    AND receipt.world_id = p_world AND receipt.actor_id = boundary.player_id
    AND receipt.outcome->'ok' = 'true'::jsonb
    AND receipt.outcome #>> '{provenance,controller_id}' = boundary.controller_id
    AND receipt.outcome #>> '{observation,cycle}' = boundary.cycle::text
    AND receipt.outcome->'events' @> jsonb_build_array(jsonb_build_object(
      'event_id',boundary.event_id,'event_type','WAIT','sequence',boundary.sequence))
  WHERE lease.body->>'schema' = 'annex-task-execution-lease/1'
    AND lease.body->>'actor_id' = p_actor AND lease.body->>'controller_id' = p_controller
    AND lease.body->>'assignment_event_id' = p_task->>'assignment_event_id'
  ORDER BY boundary.sequence ASC
  LIMIT 1
$$;

CREATE FUNCTION fixture_commission.annex_standby_ready(
  p_world text, p_project jsonb, p_task jsonb, p_actor text, p_controller text, p_cycle integer
) RETURNS boolean LANGUAGE sql STABLE STRICT SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.noema_settled_events e
    WHERE e.world_id = p_world AND e.player_id = p_actor AND e.controller_id = p_controller
      AND e.event_id = p_project #>> ARRAY['collaborators',p_actor,'task_ready_event_id']
      AND e.cycle = p_cycle AND e.event_type = 'FIXTURE_ANNEX_LIFECYCLE'
      AND e.payload->>'operation' = 'TASK_READY'
      AND e.payload->>'project_id' = 'project.test.1'
      AND e.payload->>'assignment_event_id' = p_task->>'assignment_event_id'
  )
$$;

CREATE FUNCTION fixture_commission.apply_lifecycle(
  p_world text, p_genesis text, p_revision bigint, p_sequence integer,
  p_project_revision integer, p_topology_revision integer,
  p_actor text, p_controller text, p_key text, p_operation text,
  p_resolve_only boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  project_id constant text := 'project.test.1';
  task_id constant text := 'task.annex.assemble';
  reservation_id constant text := 'reservation.annex.ferrous';
  resource_id constant text := 'resource.ferrous_ore.refined';
  cost_profile_id constant text := 'cost.test.annex.refined-ferrous-ore';
  cost_profile_digest constant text := 'sha256:672f114e75ba1f6b10ca96decea718af92b3f7942afe4baa9330702873aeef52';
  owner_operation boolean;
  scoped fixture_commission.lifecycle_scope%ROWTYPE;
  standby fixture_commission.recovery_scope%ROWTYPE;
  recovery_enabled boolean;
  active_assignee text;
  active_controller text;
  departure jsonb;
  expired_lease jsonb;
  execution_lease jsonb;
  bundle jsonb;
  head public.noema_world_heads%ROWTYPE;
  player jsonb;
  parent_room jsonb;
  projects jsonb;
  project jsonb;
  next_project jsonb;
  available integer;
  remaining_lots jsonb;
  source_lots jsonb;
  funded_player jsonb;
  demand_sources jsonb;
  demand_evidence jsonb;
  reservation jsonb;
  task jsonb;
  task_state text;
  expected_task_state text;
  prior_state text;
  next_state jsonb;
  event jsonb;
  event_id text;
  v_intent text;
  v_scope_pin text;
  settlement text;
  receipt jsonb;
  outcome jsonb;
BEGIN
  IF p_operation IN ('PROJECT_PROPOSE', 'PROJECT_AUTHORIZE', 'PROJECT_FUND', 'TASK_ASSIGN', 'TASK_REASSIGN', 'PROJECT_VALIDATE') THEN
    owner_operation := true;
  ELSIF p_operation IN ('COLLABORATOR_JOIN', 'TASK_ACCEPT', 'TASK_PROGRESS', 'TASK_RENEW', 'TASK_READY', 'TASK_COMPLETE') THEN
    owner_operation := false;
  ELSE
    RAISE EXCEPTION 'INVALID_ANNEX_LIFECYCLE_OPERATION';
  END IF;
  IF p_revision IS NULL OR p_sequence IS NULL OR p_project_revision IS NULL OR p_topology_revision IS NULL THEN
    RAISE EXCEPTION 'INVALID_ANNEX_LIFECYCLE_REQUEST';
  END IF;
  IF p_resolve_only IS TRUE AND p_operation <> 'TASK_RENEW' THEN
    RAISE EXCEPTION 'INVALID_ANNEX_RESOLUTION_OPERATION';
  END IF;

  -- Registration and effectful settlement use the same lock. Match the exact
  -- retained command before reading any current Writer coordinates.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_world, 713249));
  SELECT * INTO scoped FROM fixture_commission.lifecycle_scope WHERE world_id = p_world;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_ANNEX_LIFECYCLE_SCOPE'; END IF;
  SELECT * INTO standby FROM fixture_commission.recovery_scope WHERE world_id = p_world;
  recovery_enabled := FOUND;
  IF recovery_enabled AND (standby.standby_actor_id IN (scoped.owner_actor_id, scoped.collaborator_actor_id)
      OR standby.standby_controller_id IN (scoped.owner_controller_id, scoped.collaborator_controller_id)) THEN
    RAISE EXCEPTION 'INVALID_ANNEX_RECOVERY_SCOPE';
  END IF;
  IF (owner_operation AND (p_actor IS DISTINCT FROM scoped.owner_actor_id
          OR p_controller IS DISTINCT FROM scoped.owner_controller_id))
      OR (NOT owner_operation AND NOT (p_actor IS NOT DISTINCT FROM scoped.collaborator_actor_id
          AND p_controller IS NOT DISTINCT FROM scoped.collaborator_controller_id)
          AND NOT (recovery_enabled AND p_actor IS NOT DISTINCT FROM standby.standby_actor_id
            AND p_controller IS NOT DISTINCT FROM standby.standby_controller_id))
      OR (p_operation = 'TASK_REASSIGN' AND NOT recovery_enabled)
      OR (p_operation = 'TASK_READY' AND (standby.lease_duration_cycles IS NULL
        OR p_actor IS DISTINCT FROM standby.standby_actor_id OR p_controller IS DISTINCT FROM standby.standby_controller_id)) THEN
    RAISE EXCEPTION 'INVALID_ANNEX_LIFECYCLE_SCOPE';
  END IF;
  v_scope_pin := fixture_commission.intent(p_world, p_genesis, p_revision, p_sequence, p_project_revision,
    p_topology_revision, scoped.owner_actor_id, scoped.owner_controller_id, p_key);
  IF v_scope_pin IS NULL THEN
    RAISE EXCEPTION 'INVALID_ANNEX_LIFECYCLE_SCOPE';
  END IF;

  v_intent := fixture_commission.digest(jsonb_build_array(
    'fixture-annex-lifecycle/signed-demand/v1', p_world, p_genesis, p_revision, p_sequence,
    cost_profile_id, cost_profile_digest, v_scope_pin,
    p_project_revision, p_topology_revision, p_actor, p_controller, p_key, p_operation,
    scoped.owner_actor_id, scoped.owner_controller_id,
    scoped.collaborator_actor_id, scoped.collaborator_controller_id));
  IF recovery_enabled THEN
    v_intent := fixture_commission.digest(jsonb_build_array('fixture-annex-recovery/v1', v_intent,
      standby.standby_actor_id, standby.standby_controller_id));
  END IF;
  IF standby.lease_duration_cycles IS NOT NULL THEN
    v_intent := fixture_commission.digest(jsonb_build_array('fixture-annex-execution-lease/v1', v_intent,
      standby.lease_duration_cycles));
  ELSIF p_operation = 'TASK_RENEW' THEN
    RAISE EXCEPTION 'INVALID_ANNEX_RECOVERY_SCOPE';
  END IF;
  settlement := p_world || '.annex-lifecycle.' || substr(v_intent, 8);
  event_id := settlement || '.event';

  receipt := public.noema_get_command_settlement(p_world, p_actor, p_key, v_intent);
  IF receipt IS DISTINCT FROM 'null'::jsonb THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.noema_command_settlements r
      WHERE r.settlement_id = settlement AND r.world_id = p_world AND r.actor_id = p_actor
        AND r.idempotency_key = p_key AND r.intent_digest = v_intent
    ) THEN RAISE EXCEPTION 'MISSING_ANNEX_LIFECYCLE_ORIGIN'; END IF;
    RETURN receipt;
  END IF;

  SELECT * INTO head FROM public.noema_world_heads WHERE world_id = p_world FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'MISSING_CANONICAL_HEAD'; END IF;
  IF head.genesis_id IS DISTINCT FROM p_genesis THEN RAISE EXCEPTION 'STALE_GENESIS'; END IF;
  IF head.checkpoint_revision IS DISTINCT FROM head.revision
      OR head.status IS DISTINCT FROM 'ACTIVE' OR head.settlement_health IS DISTINCT FROM 'HEALTHY'
      OR head.state_json->>'world_id' IS DISTINCT FROM p_world
      OR head.state_json->>'sequence' IS DISTINCT FROM head.sequence::text
      OR head.state_json->>'cycle' IS DISTINCT FROM head.cycle::text THEN
    RAISE EXCEPTION 'STALE_CANONICAL_HEAD';
  END IF;
  IF head.state_digest IS DISTINCT FROM fixture_commission.digest(head.state_json)
      OR (head.canonical_state_json IS NOT NULL
          AND head.canonical_state_json IS DISTINCT FROM fixture_commission.canonical(head.state_json)) THEN
    RAISE EXCEPTION 'UNSUPPORTED_FIXTURE_STATE_ENCODING';
  END IF;
  IF head.revision IS DISTINCT FROM p_revision OR head.sequence IS DISTINCT FROM p_sequence THEN
    IF p_operation = 'TASK_RENEW' AND standby.lease_duration_cycles IS NOT NULL
        AND p_revision >= 1 AND p_sequence >= 0 AND head.revision > p_revision AND head.sequence >= p_sequence THEN
      RETURN jsonb_build_object(
        'schema','annex-lifecycle-resolution/1','ok',false,'status','NOT_APPLIED','reason','STALE_WRITER_HEAD',
        'world_id',p_world,'genesis_id',p_genesis,'project_id',project_id,'player_id',p_actor,'controller_id',p_controller,
        'idempotency_key',p_key,'operation',p_operation,'expected_revision',p_revision,'expected_sequence',p_sequence,
        'project_revision',p_project_revision,'topology_revision',p_topology_revision,
        'revision',head.revision,'sequence',head.sequence);
    END IF;
    RAISE EXCEPTION 'STALE_CANONICAL_HEAD';
  END IF;
  IF p_resolve_only IS TRUE THEN
    RETURN 'null'::jsonb;
  END IF;

  player := head.state_json->'players'->p_actor;
  IF player->'entered' IS DISTINCT FROM 'true'::jsonb
      OR coalesce(nullif(player->>'lifecycle_status', ''), 'ACTIVE') IS DISTINCT FROM 'ACTIVE' THEN
    RAISE EXCEPTION 'RESIDENT_NOT_ACTIVE';
  END IF;
  IF p_topology_revision IS DISTINCT FROM 4
      OR head.state_json->>'topology_revision' IS DISTINCT FROM p_topology_revision::text THEN
    RAISE EXCEPTION 'STALE_TOPOLOGY';
  END IF;
  parent_room := head.state_json #> '{rooms,room.origin}';
  IF parent_room->>'room_id' IS DISTINCT FROM 'room.origin'
      OR coalesce(parent_room->'hidden' = 'true'::jsonb, false)
      OR (head.state_json->'rooms') ? 'room.annex.1' THEN
    RAISE EXCEPTION 'INVALID_ANNEX_SITE';
  END IF;

  projects := coalesce(head.state_json->'projects', '{}'::jsonb);
  IF jsonb_typeof(projects) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_ANNEX_PROJECT_STATE'; END IF;
  project := projects->project_id;

  IF p_operation = 'PROJECT_PROPOSE' THEN
    IF project IS NOT NULL OR p_project_revision IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'STALE_PROJECT'; END IF;
    IF player->>'room_id' IS DISTINCT FROM 'room.origin' THEN
      RAISE EXCEPTION 'ANNEX_DEMAND_NOT_COLOCATED';
    END IF;
    demand_sources := fixture_commission.annex_contract_demand(p_world, head.state_json, head.sequence, head.cycle);
    IF jsonb_array_length(demand_sources) < 2 THEN RAISE EXCEPTION 'INSUFFICIENT_SIGNED_ANNEX_DEMAND'; END IF;
    demand_evidence := jsonb_build_object(
      'schema', 'fixture.annex-contract-demand/v1', 'writer_revision', head.revision,
      'world_sequence', head.sequence, 'cycle', head.cycle, 'contracts', demand_sources);
    SELECT body INTO STRICT bundle FROM fixture_commission.spec_bundle WHERE world_id = p_world;
    IF bundle #>> '{project,cost_profile_id}' IS DISTINCT FROM cost_profile_id
        OR bundle #>> '{project,cost_profile_digest}' IS DISTINCT FROM cost_profile_digest THEN
      RAISE EXCEPTION 'UNADMITTED_FERROUS_FIXTURE_PROFILE';
    END IF;
    next_project := (bundle->'project') || jsonb_build_object(
      'world_id', p_world, 'owner_player_id', p_actor, 'state', 'PROPOSED',
      'created_cycle', head.cycle, 'expected_topology_revision', p_topology_revision,
      'collaborators', '{}'::jsonb, 'tasks', '{}'::jsonb, 'reservations', '{}'::jsonb,
      'demand_evidence', demand_evidence);
  ELSE
    IF project->>'project_id' IS DISTINCT FROM project_id OR project->>'world_id' IS DISTINCT FROM p_world
        OR project->>'owner_player_id' IS DISTINCT FROM scoped.owner_actor_id
        OR project->>'revision' IS DISTINCT FROM p_project_revision::text
        OR project->>'cost_profile_id' IS DISTINCT FROM cost_profile_id
        OR project->>'cost_profile_digest' IS DISTINCT FROM cost_profile_digest
        OR project->>'parent_area_id' IS DISTINCT FROM 'area.origin'
        OR project->>'expected_topology_revision' IS DISTINCT FROM p_topology_revision::text THEN
      RAISE EXCEPTION 'STALE_PROJECT';
    END IF;
    prior_state := project->>'state';
    task := project->'tasks'->task_id;
    reservation := project->'reservations'->reservation_id;
    next_project := project;
    IF recovery_enabled AND task #>> '{recovery,standby_actor_id}' = standby.standby_actor_id
        AND task #>> '{recovery,standby_controller_id}' = standby.standby_controller_id THEN
      active_assignee := standby.standby_actor_id;
      active_controller := standby.standby_controller_id;
    ELSE
      active_assignee := scoped.collaborator_actor_id;
      active_controller := scoped.collaborator_controller_id;
    END IF;
  END IF;

  CASE p_operation
  WHEN 'PROJECT_PROPOSE' THEN
    NULL; -- Created above after confirming the exact pinned source and absence.
  WHEN 'PROJECT_AUTHORIZE' THEN
    IF prior_state IS DISTINCT FROM 'PROPOSED' THEN RAISE EXCEPTION 'INVALID_ANNEX_TRANSITION'; END IF;
    next_project := project || jsonb_build_object('state', 'AUTHORIZED', 'authorization_decision',
      jsonb_build_object('decision', 'AUTHORIZED', 'actor_id', p_actor, 'event_id', event_id));
  WHEN 'PROJECT_FUND' THEN
    IF prior_state IS DISTINCT FROM 'AUTHORIZED' OR reservation IS NOT NULL THEN
      RAISE EXCEPTION 'INVALID_ANNEX_TRANSITION';
    END IF;
    available := fixture_commission.ferrous_lots_available(head.state_json, p_actor);
    IF available IS NULL THEN RAISE EXCEPTION 'UNSUPPORTED_ANNEX_MATERIAL_HOLD'; END IF;
    IF available < 2 THEN RAISE EXCEPTION 'INSUFFICIENT_ANNEX_REFINED_FERROUS'; END IF;

    SELECT jsonb_build_array(value || jsonb_build_object('amount', 2)) INTO STRICT source_lots
    FROM jsonb_array_elements(player->'material_lots')
    WHERE value->>'material' = 'FERROUS_ORE' AND value->>'grade' = 'REFINED';
    SELECT coalesce(jsonb_agg(
      CASE WHEN bucket.value->>'material' = 'FERROUS_ORE' AND bucket.value->>'grade' = 'REFINED'
        THEN bucket.value || jsonb_build_object('amount', available - 2) ELSE bucket.value END
      ORDER BY bucket.ord), '[]'::jsonb)
    INTO remaining_lots
    FROM jsonb_array_elements(player->'material_lots') WITH ORDINALITY AS bucket(value, ord)
    WHERE available > 2 OR NOT (bucket.value->>'material' = 'FERROUS_ORE' AND bucket.value->>'grade' = 'REFINED');

    funded_player := jsonb_set(player, '{material_lots}', remaining_lots, false);
    funded_player := jsonb_set(funded_player, '{budgets,storage}',
      to_jsonb((player #>> '{budgets,storage}')::integer + 2), false);
    IF remaining_lots = '[]'::jsonb THEN
      funded_player := funded_player #- '{lot_grades,storage}' #- '{lot_origins,storage}';
    END IF;
    reservation := jsonb_build_object(
      'resource_id', resource_id, 'material', 'FERROUS_ORE', 'grade', 'REFINED',
      'cost_profile_digest', cost_profile_digest, 'source_owner_player_id', p_actor,
      'source_lots', source_lots, 'escrow_lots', source_lots,
      'reserved', 2, 'consumed', 0, 'released', 0, 'remaining', 2);
    next_project := jsonb_set(project || jsonb_build_object('state', 'FUNDED',
      'reservation_ids', jsonb_build_array(reservation_id)), ARRAY['reservations', reservation_id], reservation);
  WHEN 'COLLABORATOR_JOIN' THEN
    IF prior_state IS DISTINCT FROM 'FUNDED' OR project->'collaborators'->p_actor IS NOT NULL THEN
      RAISE EXCEPTION 'INVALID_ANNEX_TRANSITION';
    END IF;
    next_project := jsonb_set(project, ARRAY['collaborators', p_actor], jsonb_build_object(
      'player_id', p_actor, 'role', 'BUILDER', 'state', 'JOINED', 'joined_event_id', event_id));
  WHEN 'TASK_ASSIGN' THEN
    IF prior_state IS DISTINCT FROM 'FUNDED' OR task IS NOT NULL
        OR project #>> ARRAY['collaborators', scoped.collaborator_actor_id, 'state'] IS DISTINCT FROM 'JOINED' THEN
      RAISE EXCEPTION 'INVALID_ANNEX_TRANSITION';
    END IF;
    next_project := jsonb_set(project, ARRAY['tasks', task_id], jsonb_build_object(
      'task_id', task_id, 'assignee_player_id', scoped.collaborator_actor_id, 'state', 'ASSIGNED',
      'required', true, 'assignment_event_id', event_id));
  WHEN 'TASK_REASSIGN' THEN
    departure := fixture_commission.annex_task_departure(
      p_world, head.state_json, task, scoped.collaborator_actor_id, scoped.collaborator_controller_id, p_sequence);
    IF departure IS NULL AND standby.lease_duration_cycles IS NOT NULL AND NOT (head.state_json ? 'player_tempo') THEN
      expired_lease := fixture_commission.annex_task_lease_expiry(
        p_world, task, scoped.collaborator_actor_id, scoped.collaborator_controller_id, p_sequence, head.cycle);
    END IF;
    IF prior_state IS DISTINCT FROM 'IN_PROGRESS' OR (departure IS NULL AND expired_lease IS NULL)
        OR (expired_lease IS NOT NULL AND NOT fixture_commission.annex_standby_ready(
          p_world, project, task, standby.standby_actor_id, standby.standby_controller_id, head.cycle))
        OR project #>> ARRAY['collaborators', standby.standby_actor_id, 'state'] IS DISTINCT FROM 'JOINED'
        OR head.state_json #> ARRAY['players', standby.standby_actor_id, 'entered'] IS DISTINCT FROM 'true'::jsonb
        OR coalesce(nullif(head.state_json #>> ARRAY['players',standby.standby_actor_id,'lifecycle_status'],''),'ACTIVE')
          IS DISTINCT FROM 'ACTIVE'
        OR NOT fixture_commission.ferrous_reservation_valid(reservation, scoped.owner_actor_id, cost_profile_digest, false) THEN
      RAISE EXCEPTION 'ANNEX_RECOVERY_NOT_AVAILABLE';
    END IF;
    task := (task - 'last_event_id' - 'execution_lease') || jsonb_build_object(
      'state', 'ASSIGNED', 'assignee_player_id', standby.standby_actor_id, 'assignment_event_id', event_id,
      'recovery', coalesce(departure, expired_lease) || jsonb_build_object(
        'original_actor_id', scoped.collaborator_actor_id, 'original_controller_id', scoped.collaborator_controller_id,
        'original_assignment_event_id', task->>'assignment_event_id',
        'standby_actor_id', standby.standby_actor_id, 'standby_controller_id', standby.standby_controller_id));
    IF expired_lease IS NOT NULL THEN
      task := jsonb_set(task, '{recovery,standby_ready_event_id}',
        project #> ARRAY['collaborators',standby.standby_actor_id,'task_ready_event_id']);
    END IF;
    next_project := jsonb_set(project, ARRAY['tasks', task_id], task);
  WHEN 'TASK_READY' THEN
    expired_lease := fixture_commission.annex_task_lease_expiry(
      p_world, task, scoped.collaborator_actor_id, scoped.collaborator_controller_id, p_sequence, head.cycle);
    IF prior_state IS DISTINCT FROM 'IN_PROGRESS' OR expired_lease IS NULL OR head.state_json ? 'player_tempo'
        OR project #>> ARRAY['collaborators', p_actor, 'state'] IS DISTINCT FROM 'JOINED'
        OR NOT fixture_commission.ferrous_reservation_valid(reservation, scoped.owner_actor_id, cost_profile_digest, false)
        OR fixture_commission.annex_standby_ready(p_world, project, task, p_actor, p_controller, head.cycle) THEN
      RAISE EXCEPTION 'ANNEX_STANDBY_READINESS_REFUSED';
    END IF;
    next_project := jsonb_set(project, ARRAY['collaborators',p_actor,'task_ready_event_id'], to_jsonb(event_id));
  WHEN 'TASK_ACCEPT', 'TASK_PROGRESS', 'TASK_RENEW', 'TASK_COMPLETE' THEN
    IF task->>'assignee_player_id' IS DISTINCT FROM p_actor OR p_actor IS DISTINCT FROM active_assignee
        OR p_controller IS DISTINCT FROM active_controller
        OR project #>> ARRAY['collaborators', p_actor, 'state'] IS DISTINCT FROM 'JOINED' THEN
      RAISE EXCEPTION 'INVALID_ANNEX_ASSIGNEE';
    END IF;
    CASE p_operation
    WHEN 'TASK_ACCEPT' THEN expected_task_state := 'ASSIGNED'; task_state := 'ACCEPTED';
    WHEN 'TASK_PROGRESS' THEN expected_task_state := 'ACCEPTED'; task_state := 'IN_PROGRESS';
    WHEN 'TASK_RENEW' THEN expected_task_state := 'IN_PROGRESS'; task_state := 'IN_PROGRESS';
    WHEN 'TASK_COMPLETE' THEN expected_task_state := 'IN_PROGRESS'; task_state := 'COMPLETED';
    END CASE;
    IF task->>'state' IS DISTINCT FROM expected_task_state
        OR prior_state IS DISTINCT FROM (CASE WHEN p_operation IN ('TASK_COMPLETE','TASK_RENEW') OR task ? 'recovery'
          THEN 'IN_PROGRESS' ELSE 'FUNDED' END) THEN
      RAISE EXCEPTION 'INVALID_ANNEX_TRANSITION';
    END IF;
    IF standby.lease_duration_cycles IS NOT NULL AND p_operation IN ('TASK_PROGRESS','TASK_RENEW','TASK_COMPLETE') THEN
      IF head.state_json ? 'player_tempo' OR head.cycle > 2147483647 - standby.lease_duration_cycles THEN
        RAISE EXCEPTION 'UNSUPPORTED_ANNEX_LEASE_CLOCK';
      END IF;
      IF p_operation IN ('TASK_RENEW','TASK_COMPLETE') AND (
          task #>> '{execution_lease,schema}' IS DISTINCT FROM 'annex-task-execution-lease/1'
          OR task #>> '{execution_lease,actor_id}' IS DISTINCT FROM p_actor
          OR task #>> '{execution_lease,controller_id}' IS DISTINCT FROM p_controller
          OR task #>> '{execution_lease,assignment_event_id}' IS DISTINCT FROM task->>'assignment_event_id'
          OR jsonb_typeof(task #> '{execution_lease,expires_cycle}') IS DISTINCT FROM 'number'
          OR NOT coalesce(task #>> '{execution_lease,expires_cycle}' ~ '^[0-9]{1,10}$',false)
          OR NOT coalesce((task #> '{execution_lease,expires_cycle}') > to_jsonb(head.cycle),false)) THEN
        RAISE EXCEPTION 'ANNEX_TASK_LEASE_EXPIRED';
      END IF;
      IF p_operation = 'TASK_RENEW'
          AND NOT coalesce((task #> '{execution_lease,granted_cycle}') < to_jsonb(head.cycle),false) THEN
        RAISE EXCEPTION 'ANNEX_TASK_LEASE_RENEW_NOT_DUE';
      END IF;
      IF p_operation = 'TASK_RENEW' AND (
          task #> '{execution_lease,renewals}' IS DISTINCT FROM '0'::jsonb
          OR task #> '{execution_lease,expires_cycle}' IS DISTINCT FROM to_jsonb(head.cycle + 1)) THEN
        RAISE EXCEPTION 'ANNEX_TASK_LEASE_RENEWAL_LIMIT';
      END IF;
      IF p_operation IN ('TASK_PROGRESS','TASK_RENEW') THEN
        execution_lease := jsonb_build_object('schema','annex-task-execution-lease/1',
          'actor_id',p_actor,'controller_id',p_controller,'assignment_event_id',task->>'assignment_event_id',
          'grant_event_id',event_id,'granted_cycle',head.cycle,'expires_cycle',head.cycle + standby.lease_duration_cycles,
          'renewals',CASE WHEN p_operation = 'TASK_RENEW' THEN 1 ELSE 0 END);
        task := task || jsonb_build_object('execution_lease',execution_lease);
      ELSE
        task := task - 'execution_lease';
      END IF;
    END IF;
    task := task || jsonb_build_object('state', task_state);
    IF p_operation <> 'TASK_RENEW' THEN
      task := task || jsonb_build_object('last_event_id', event_id);
    END IF;
    next_project := jsonb_set(project, ARRAY['tasks', task_id], task);
    IF p_operation = 'TASK_PROGRESS' THEN
      next_project := next_project || jsonb_build_object('state', 'IN_PROGRESS');
    ELSIF p_operation = 'TASK_COMPLETE' THEN
      IF NOT fixture_commission.ferrous_reservation_valid(
          reservation, scoped.owner_actor_id, cost_profile_digest, false) THEN
        RAISE EXCEPTION 'INVALID_ANNEX_RESERVATION';
      END IF;
      next_project := jsonb_set(next_project, ARRAY['reservations', reservation_id],
        reservation || jsonb_build_object('consumed', 2, 'remaining', 0, 'escrow_lots', jsonb_build_array()));
    END IF;
  WHEN 'PROJECT_VALIDATE' THEN
    IF prior_state IS DISTINCT FROM 'IN_PROGRESS' OR task->>'state' IS DISTINCT FROM 'COMPLETED'
        OR (SELECT count(*) FROM jsonb_object_keys(project->'tasks')) <> 1
        OR task->>'assignee_player_id' IS DISTINCT FROM active_assignee
        OR NOT EXISTS (
          SELECT 1 FROM public.noema_settled_events e
          WHERE e.world_id = p_world AND e.player_id = active_assignee AND e.controller_id = active_controller
            AND e.event_id = task->>'last_event_id' AND e.payload->>'operation' = 'TASK_COMPLETE'
        ) THEN
      RAISE EXCEPTION 'INCOMPLETE_ANNEX_WORK';
    END IF;
    IF NOT fixture_commission.ferrous_reservation_valid(
        reservation, scoped.owner_actor_id, cost_profile_digest, true) THEN
      RAISE EXCEPTION 'INVALID_ANNEX_RESERVATION';
    END IF;
    next_project := project || jsonb_build_object('state', 'VALIDATING', 'validation', jsonb_build_object(
      'result', 'PASSED', 'topology_revision', p_topology_revision, 'event_id', event_id,
      'completion_event_id', task->>'last_event_id'));
  END CASE;

  next_project := next_project || jsonb_build_object('revision', p_project_revision + 1, 'updated_cycle', head.cycle);
  next_state := head.state_json || jsonb_build_object('sequence', p_sequence + 1,
    'projects', jsonb_set(projects, ARRAY[project_id], next_project));
  IF p_operation = 'PROJECT_FUND' THEN
    next_state := jsonb_set(next_state, ARRAY['players', p_actor], funded_player, false);
    IF fixture_commission.ferrous_lots_available(next_state, p_actor) IS DISTINCT FROM available - 2
        OR NOT fixture_commission.ferrous_reservation_valid(
          reservation, p_actor, cost_profile_digest, false) THEN
      RAISE EXCEPTION 'INVALID_ANNEX_RESERVATION';
    END IF;
  END IF;

  event := jsonb_build_object('world_id', p_world, 'event_id', event_id, 'event_type', 'FIXTURE_ANNEX_LIFECYCLE',
    'cycle', head.cycle, 'sequence', p_sequence + 1, 'previous_digest', head.ledger_head_digest,
    'payload', jsonb_build_object('operation', p_operation, 'project_id', project_id,
      'project_revision_before', p_project_revision, 'project_revision', p_project_revision + 1,
      'project_state', next_project->>'state', 'topology_revision', p_topology_revision));
  IF demand_evidence IS NOT NULL THEN
    event := jsonb_set(event, '{payload,demand_evidence_digest}',
      to_jsonb(fixture_commission.digest(demand_evidence)));
  END IF;
  IF p_operation = 'TASK_REASSIGN' THEN
    event := jsonb_set(event, '{payload,recovery}', task->'recovery');
  END IF;
  IF p_operation = 'TASK_READY' THEN
    event := jsonb_set(event, '{payload,assignment_event_id}', task->'assignment_event_id');
  END IF;
  IF execution_lease IS NOT NULL THEN
    event := jsonb_set(event, '{payload,execution_lease}', execution_lease);
  END IF;
  event := event || jsonb_build_object('digest', fixture_commission.digest(event),
    'player_id', p_actor, 'controller_id', p_controller);
  outcome := event->'payload' || jsonb_build_object('ok', true, 'event_id', event_id);
  receipt := public.noema_commit_command_settlement(
    settlement, p_world, p_revision, head.writer_generation, p_genesis, 'ACTIVE', 'HEALTHY',
    next_state, fixture_commission.canonical(next_state), fixture_commission.digest(next_state),
    jsonb_build_array(event), p_actor, p_key, v_intent, outcome,
    p_allow_bootstrap := false, p_force_checkpoint := true, p_is_checkpoint := true);
  IF receipt->'idempotent' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'UNEXPECTED_WRITER_ACK'; END IF;
  RETURN receipt || jsonb_build_object('outcome', outcome);
END;
$$;

REVOKE ALL ON TABLE fixture_commission.lifecycle_scope FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE fixture_commission.recovery_scope FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION fixture_commission.reject_recovery_scope_change()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION fixture_commission.reject_late_recovery_scope()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION fixture_commission.reject_sealed_lease_base_change()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION fixture_commission.annex_task_departure(text,jsonb,jsonb,text,text,integer)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION fixture_commission.annex_task_lease_expiry(text,jsonb,text,text,integer,integer)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION fixture_commission.annex_standby_ready(text,jsonb,jsonb,text,text,integer)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION fixture_commission.apply_lifecycle(text,text,bigint,integer,integer,integer,text,text,text,text,boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fixture_commission.apply_lifecycle(text,text,bigint,integer,integer,integer,text,text,text,text,boolean)
  TO service_role;
