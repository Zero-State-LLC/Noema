-- Disposable, receipt-free decision observation for the joined Orin fixture.
-- Verified Worker authentication supplies all arguments. Install after the
-- private commission and lifecycle scopes have been defined.
CREATE FUNCTION fixture_commission.read_initiative(
  p_world text, p_actor text, p_controller text
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  scoped fixture_commission.lifecycle_scope%ROWTYPE;
  standby fixture_commission.recovery_scope%ROWTYPE;
  pinned fixture_commission.spec_bundle%ROWTYPE;
  head public.noema_world_heads%ROWTYPE;
  caller_role text;
  capabilities jsonb;
  topology_revision integer;
  player jsonb;
  site_visible boolean;
  public_room_count integer := 0;
  rooms_without_workshop integer := 0;
  site_workshops integer := 0;
  pending_orders integer := 0;
  refined_ferrous_available integer;
  project jsonb;
  task jsonb;
  reservation jsonb;
  own_project jsonb := 'null'::jsonb;
  own_task jsonb := 'null'::jsonb;
  own_reservation jsonb := 'null'::jsonb;
  departure jsonb;
  expiration jsonb;
  standby_ready boolean;
  current_lease jsonb;
  renewal_due boolean;
BEGIN
  SELECT * INTO scoped FROM fixture_commission.lifecycle_scope WHERE world_id = p_world;
  IF NOT FOUND THEN RETURN 'null'::jsonb; END IF;
  SELECT * INTO standby FROM fixture_commission.recovery_scope WHERE world_id = p_world
    AND standby_actor_id NOT IN (scoped.owner_actor_id, scoped.collaborator_actor_id)
    AND standby_controller_id NOT IN (scoped.owner_controller_id, scoped.collaborator_controller_id);
  SELECT * INTO pinned FROM fixture_commission.spec_bundle WHERE world_id = p_world;
  IF NOT FOUND OR pinned.actor_id IS DISTINCT FROM scoped.owner_actor_id
      OR pinned.controller_id IS DISTINCT FROM scoped.owner_controller_id
      OR fixture_commission.intent(p_world, pinned.genesis_id, 0, 0, 0, 0,
        scoped.owner_actor_id, scoped.owner_controller_id, 'fixture-internal-read-proof') IS NULL THEN
    RETURN 'null'::jsonb;
  END IF;

  IF p_actor = scoped.owner_actor_id AND p_controller = scoped.owner_controller_id THEN
    caller_role := 'OWNER';
    capabilities := jsonb_build_array(
      'PROJECT_PROPOSE', 'PROJECT_AUTHORIZE', 'PROJECT_FUND', 'TASK_ASSIGN', 'PROJECT_VALIDATE', 'PROJECT_COMMISSION');
  ELSIF (p_actor = scoped.collaborator_actor_id AND p_controller = scoped.collaborator_controller_id)
      OR (p_actor = standby.standby_actor_id AND p_controller = standby.standby_controller_id) THEN
    caller_role := 'COLLABORATOR';
    capabilities := jsonb_build_array('COLLABORATOR_JOIN', 'TASK_ACCEPT', 'TASK_PROGRESS', 'TASK_COMPLETE');
  ELSE
    RETURN 'null'::jsonb;
  END IF;

  -- A STABLE read over the request's PostgreSQL snapshot, with no write lock
  -- or state mutation. A delta-only head is unavailable to this fixture.
  SELECT * INTO head FROM public.noema_world_heads WHERE world_id = p_world;
  IF NOT FOUND OR head.genesis_id IS DISTINCT FROM pinned.genesis_id
      OR head.checkpoint_revision IS DISTINCT FROM head.revision
      OR head.revision < 1 OR head.revision > 9007199254740991
      OR head.status IS DISTINCT FROM 'ACTIVE' OR head.settlement_health IS DISTINCT FROM 'HEALTHY'
      OR head.state_json->>'world_id' IS DISTINCT FROM p_world
      OR head.state_json->>'sequence' IS DISTINCT FROM head.sequence::text
      OR head.state_json->>'cycle' IS DISTINCT FROM head.cycle::text
      OR head.state_json->>'topology_revision' IS NULL
      OR head.state_json->>'topology_revision' NOT IN ('4', '5')
      OR jsonb_typeof(head.state_json->'rooms') IS DISTINCT FROM 'object'
      OR head.state_digest IS DISTINCT FROM fixture_commission.digest(head.state_json) THEN
    RETURN 'null'::jsonb;
  END IF;
  topology_revision := (head.state_json->>'topology_revision')::integer;

  player := head.state_json->'players'->p_actor;
  IF player->'entered' IS DISTINCT FROM 'true'::jsonb
      OR coalesce(nullif(player->>'lifecycle_status', ''), 'ACTIVE') IS DISTINCT FROM 'ACTIVE' THEN
    RETURN 'null'::jsonb;
  END IF;

  -- No private or remote room details. The signed Player must be present at
  -- the fixed survey site to receive aggregate public capacity/workload.
  site_visible := coalesce(player->>'room_id' = 'room.origin', false) AND EXISTS (
    SELECT 1 FROM jsonb_each(head.state_json->'rooms') AS r(id, data)
    WHERE r.id = 'room.origin' AND r.data->>'room_id' = r.id
      AND r.data->'hidden' IS DISTINCT FROM 'true'::jsonb
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(r.data->'tags') = 'array' THEN r.data->'tags' ELSE '[]'::jsonb END
        ) AS tags(tag) WHERE lower(tag) = 'hidden')
  );
  IF site_visible THEN
    WITH visible_rooms AS (
      SELECT id, data FROM jsonb_each(head.state_json->'rooms') AS r(id, data)
      WHERE r.data->>'room_id' = r.id AND r.data->'hidden' IS DISTINCT FROM 'true'::jsonb
        AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements_text(
            CASE WHEN jsonb_typeof(r.data->'tags') = 'array' THEN r.data->'tags' ELSE '[]'::jsonb END
          ) AS tags(tag) WHERE lower(tag) = 'hidden')
      ORDER BY id COLLATE "C"
      LIMIT 32
    ), coverage AS (
      SELECT room.id, coalesce((
        SELECT count(*) FROM (
          SELECT 1 FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(room.data->'entities') = 'array' THEN room.data->'entities' ELSE '[]'::jsonb END
          ) AS entities(e)
          WHERE e->>'entity_type' = 'INFRASTRUCTURE' AND e->>'infra_type' = 'workshop'
            AND e->'in_progress' IS DISTINCT FROM 'true'::jsonb AND e->'hidden' IS DISTINCT FROM 'true'::jsonb
            AND NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements_text(
                CASE WHEN jsonb_typeof(e->'tags') = 'array' THEN e->'tags' ELSE '[]'::jsonb END
              ) AS tags(tag) WHERE lower(tag) = 'hidden')
          LIMIT 32
        ) AS explicit_ready
      ), 0) AS workshops
      FROM visible_rooms AS room
    )
    SELECT count(*), count(*) FILTER (WHERE workshops = 0),
      coalesce(max(workshops) FILTER (WHERE id = 'room.origin'), 0)
    INTO public_room_count, rooms_without_workshop, site_workshops
    FROM coverage;

    pending_orders := jsonb_array_length(fixture_commission.annex_contract_demand(
      p_world, head.state_json, head.sequence, head.cycle));
  END IF;

  -- Reuse the funding guard against this same canonical snapshot. Inventory
  -- that fails the guard supplies no provably spendable units to the planner.
  refined_ferrous_available := coalesce(fixture_commission.ferrous_lots_available(head.state_json, p_actor), 0);

  project := head.state_json #> '{projects,project.test.1}';
  IF project IS NOT NULL THEN
    IF project->>'project_id' IS DISTINCT FROM 'project.test.1'
        OR project->>'world_id' IS DISTINCT FROM p_world
        OR project->>'owner_player_id' IS DISTINCT FROM scoped.owner_actor_id
        OR jsonb_typeof(project->'revision') IS DISTINCT FROM 'number'
        OR NOT coalesce(project->>'revision' ~ '^[1-9][0-9]{0,7}$', false)
        OR NOT coalesce(project->>'state' IN (
          'PROPOSED', 'AUTHORIZED', 'FUNDED', 'IN_PROGRESS', 'VALIDATING', 'COMMISSIONED'), false) THEN
      RETURN 'null'::jsonb;
    END IF;
    task := project #> '{tasks,task.annex.assemble}';
    IF task->>'task_id' = 'task.annex.assemble'
        AND task->>'state' IN ('ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED') THEN
      own_task := jsonb_build_object(
        'task_id', 'task.annex.assemble',
        'state', task->>'state',
        'assigned_to_self', coalesce(task->>'assignee_player_id' = p_actor, false));
      IF task ? 'recovery' THEN
        own_task := own_task || jsonb_build_object('recovered_assignment', true);
      END IF;
      IF standby.lease_duration_cycles IS NOT NULL AND task->>'state' = 'IN_PROGRESS'
          AND task->>'assignee_player_id' = p_actor THEN
        current_lease := task->'execution_lease';
        IF current_lease->>'schema' = 'annex-task-execution-lease/1'
            AND current_lease->>'actor_id' = p_actor AND current_lease->>'controller_id' = p_controller
            AND current_lease->>'assignment_event_id' = task->>'assignment_event_id'
            AND jsonb_typeof(current_lease->'expires_cycle') = 'number'
            AND current_lease->'expires_cycle' > to_jsonb(head.cycle) THEN
          renewal_due := coalesce(current_lease->'renewals' = '0'::jsonb
            AND current_lease->'expires_cycle' = to_jsonb(head.cycle::bigint + 1),false);
          own_task := own_task || jsonb_build_object('lease_status','ACTIVE','renewal_due',renewal_due);
          IF renewal_due THEN
            capabilities := capabilities || jsonb_build_array('TASK_RENEW');
          END IF;
        ELSE
          own_task := own_task || jsonb_build_object('lease_status','EXPIRED','renewal_due',false);
          capabilities := capabilities - 'TASK_COMPLETE';
        END IF;
      END IF;
    END IF;
    reservation := project #> '{reservations,reservation.annex.ferrous}';
    IF reservation->>'resource_id' = 'resource.ferrous_ore.refined'
        AND reservation->>'material' = 'FERROUS_ORE' AND reservation->>'grade' = 'REFINED'
        AND reservation->'reserved' = '2'::jsonb AND reservation->'released' = '0'::jsonb
        AND ((reservation->'consumed' = '0'::jsonb AND reservation->'remaining' = '2'::jsonb)
          OR (reservation->'consumed' = '2'::jsonb AND reservation->'remaining' = '0'::jsonb)) THEN
      own_reservation := jsonb_build_object(
        'resource_id', 'resource.ferrous_ore.refined', 'material', 'FERROUS_ORE', 'grade', 'REFINED',
        'reserved', reservation->'reserved',
        'consumed', reservation->'consumed', 'released', reservation->'released',
        'remaining', reservation->'remaining');
    END IF;
    own_project := jsonb_build_object(
      'project_id', 'project.test.1', 'revision', (project->>'revision')::integer, 'state', project->>'state',
      'collaborator_joined', coalesce(project #>> ARRAY['collaborators',
        CASE WHEN caller_role = 'COLLABORATOR' THEN p_actor ELSE scoped.collaborator_actor_id END,
        'state'] = 'JOINED', false),
      'task', own_task, 'reservation', own_reservation,
      'validation_passed', coalesce(project #>> '{validation,result}' = 'PASSED'
        AND project #>> '{validation,topology_revision}' = project->>'expected_topology_revision', false));
    IF standby.standby_actor_id IS NOT NULL AND (caller_role = 'OWNER'
        OR (p_actor = standby.standby_actor_id AND standby.lease_duration_cycles IS NOT NULL)) THEN
      departure := fixture_commission.annex_task_departure(
        p_world, head.state_json, task, scoped.collaborator_actor_id, scoped.collaborator_controller_id, head.sequence);
      IF departure IS NULL AND standby.lease_duration_cycles IS NOT NULL AND NOT (head.state_json ? 'player_tempo') THEN
        expiration := fixture_commission.annex_task_lease_expiry(
          p_world, task, scoped.collaborator_actor_id, scoped.collaborator_controller_id, head.sequence, head.cycle);
      END IF;
      IF (departure IS NOT NULL OR expiration IS NOT NULL)
          AND project #>> ARRAY['collaborators',standby.standby_actor_id,'state'] = 'JOINED'
          AND head.state_json #> ARRAY['players',standby.standby_actor_id,'entered'] = 'true'::jsonb
          AND coalesce(nullif(head.state_json #>> ARRAY['players',standby.standby_actor_id,'lifecycle_status'],''),'ACTIVE') = 'ACTIVE'
          AND fixture_commission.ferrous_reservation_valid(reservation, scoped.owner_actor_id, project->>'cost_profile_digest', false) THEN
        standby_ready := fixture_commission.annex_standby_ready(p_world, project, task,
          standby.standby_actor_id, standby.standby_controller_id, head.cycle);
        IF caller_role = 'OWNER' OR expiration IS NOT NULL THEN
          own_project := own_project || jsonb_build_object('recovery', jsonb_build_object(
            'status', CASE WHEN departure IS NOT NULL THEN 'COLLABORATOR_DEPARTED' ELSE 'ASSIGNMENT_LEASE_EXPIRED' END,
            'event_id', coalesce(departure,expiration)->>'event_id', 'sequence', coalesce(departure,expiration)->'sequence'));
        END IF;
        IF caller_role = 'OWNER' AND (departure IS NOT NULL OR standby_ready) THEN
          capabilities := capabilities || jsonb_build_array('TASK_REASSIGN');
        ELSIF caller_role = 'COLLABORATOR' AND expiration IS NOT NULL AND NOT standby_ready THEN
          capabilities := capabilities || jsonb_build_array('TASK_READY');
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'schema', 'annex-initiative-observation/1', 'world_id', p_world, 'genesis_id', head.genesis_id,
    'player_id', p_actor, 'controller_id', p_controller,
    'revision', head.revision, 'sequence', head.sequence, 'topology_revision', topology_revision,
    'role', caller_role, 'capabilities', capabilities, 'project', own_project,
    'materials', jsonb_build_object('material', 'FERROUS_ORE', 'grade', 'REFINED',
      'available', refined_ferrous_available, 'required', 2),
    'site', jsonb_build_object(
      'room_id', CASE WHEN site_visible THEN 'room.origin' ELSE NULL END,
      'visible', site_visible, 'co_located', site_visible,
      'capacity', jsonb_build_object('existing_ready_workshops', site_workshops,
        'annex_available', site_visible AND topology_revision = 4 AND NOT (head.state_json->'rooms' ? 'room.annex.1')),
      'demand', jsonb_build_object('public_room_count', public_room_count,
        'public_rooms_without_ready_workshop', rooms_without_workshop, 'pending_work_orders', pending_orders)));
END;
$$;

REVOKE ALL ON FUNCTION fixture_commission.read_initiative(text,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION fixture_commission.read_initiative(text,text,text)
  TO service_role;
