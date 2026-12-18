-- Private demand projection for the pinned isolated annex fixture. The two
-- workshop-only recipes and exact signed command envelope are intentionally
-- closed here. Product catalog negotiation is outside this fixture.
CREATE FUNCTION fixture_commission.annex_contract_demand(
  p_world text, p_state jsonb, p_sequence integer, p_cycle integer
) RETURNS jsonb
LANGUAGE sql STABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
  WITH candidates AS MATERIALIZED (
    SELECT row.id, row.body, row.body->>'poster_id' AS poster_id,
      row.body->>'org_id' AS org_id, row.body->>'target_item_archetype' AS archetype,
      (row.body->>'posted_cycle')::integer AS posted_cycle,
      (row.body->>'expires_cycle')::integer AS expires_cycle
    FROM jsonb_each(
      CASE WHEN jsonb_typeof(p_state->'contracts') = 'object' THEN p_state->'contracts'
        ELSE '{}'::jsonb END
    ) AS row(id, body)
    WHERE p_world ~ '^test[.]hosted-canonical[.]fixture-commission-[0-9a-f]{10}$'
      AND p_state->>'world_id' = p_world
      AND p_state #>> '{rooms,room.origin,room_id}' = 'room.origin'
      AND p_state #> '{rooms,room.origin,hidden}' IS DISTINCT FROM 'true'::jsonb
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(p_state #> '{rooms,room.origin,tags}') = 'array'
            THEN p_state #> '{rooms,room.origin,tags}' ELSE '[]'::jsonb END
        ) AS tags(tag) WHERE lower(tag) = 'hidden')
      AND row.id = row.body->>'contract_id'
      AND row.body->>'kind' = 'CRAFT_ITEM' AND row.body->>'room_id' = 'room.origin'
      AND row.body->>'status' = 'OPEN'
      AND row.body->>'target_item_archetype' IN ('arc_welder', 'cargo_rig')
      AND row.body->>'reward_resource' = 'influence' AND row.body->'reward_amount' = '1'::jsonb
      AND jsonb_typeof(row.body->'posted_cycle') = 'number'
      AND jsonb_typeof(row.body->'expires_cycle') = 'number'
      AND row.body->>'posted_cycle' ~ '^[0-9]{1,9}$'
      AND row.body->>'expires_cycle' ~ '^[0-9]{1,9}$'
      AND p_state #>> ARRAY['organizations', row.body->>'org_id', 'org_id'] = row.body->>'org_id'
      AND p_state #>> ARRAY['organizations', row.body->>'org_id', 'status'] = 'ACTIVE'
      AND p_state #>> ARRAY['organizations', row.body->>'org_id', 'creator_id'] = row.body->>'poster_id'
      AND jsonb_typeof(p_state #> ARRAY['players', row.body->>'poster_id']) = 'object'
      AND coalesce(nullif(p_state #>> ARRAY['players', row.body->>'poster_id', 'lifecycle_status'], ''), 'ACTIVE') = 'ACTIVE'
  ), grounded AS (
    SELECT c.poster_id, c.id, c.archetype, e.event_id, e.canonical_digest, e.sequence, e.settlement_id
    FROM candidates AS c
    JOIN public.noema_settled_events AS e
      ON e.world_id = p_world AND e.player_id = c.poster_id
      AND e.event_type = 'ENTITY_CREATE' AND e.cycle = c.posted_cycle
      AND e.sequence <= p_sequence
      AND e.canonical_digest ~ '^sha256:[a-f0-9]{64}$'
      AND e.payload = jsonb_build_object(
        'entity_id', c.id, 'room_id', 'room.origin', 'org_id', c.org_id, 'kind', 'CRAFT_ITEM',
        'catalog_id', 'contracts-catalog/rfc-0138', 'actor_id', c.poster_id, 'operation', 'CONTRACT_POST')
    JOIN public.noema_command_settlements AS r
      ON r.settlement_id = e.settlement_id AND r.world_id = e.world_id AND r.actor_id = c.poster_id
    WHERE c.expires_cycle = c.posted_cycle + 24 AND p_cycle BETWEEN c.posted_cycle AND c.expires_cycle
      AND r.settlement_id = 'command.' || substr(fixture_commission.digest(
        jsonb_build_array(p_world, c.poster_id, r.idempotency_key)), 8)
      AND r.intent_digest = fixture_commission.digest(jsonb_build_object(
        'command', 'CONTRACT_POST', 'protocol_version', '1', 'client_action_sequence', NULL,
        'arguments', jsonb_build_object(
          'org_id', c.org_id, 'contract_kind', 'CRAFT_ITEM', 'target_item_archetype', c.archetype,
          'reward_resource', 'influence', 'reward_amount', 1)))
      AND r.outcome->'ok' = 'true'::jsonb
      AND r.outcome #>> '{provenance,player_id}' = c.poster_id
      AND r.outcome #>> '{provenance,controller_id}' = e.controller_id AND nullif(e.controller_id, '') IS NOT NULL
      AND r.outcome #>> '{provenance,session_id}' = e.session_id AND nullif(e.session_id, '') IS NOT NULL
      AND r.outcome->'events' @> jsonb_build_array(jsonb_build_object(
        'event_id', e.event_id, 'event_type', e.event_type, 'sequence', e.sequence, 'payload', e.payload))
      AND r.outcome #> '{observation,open_contracts}' @> jsonb_build_array(jsonb_build_object(
        'contract_id', c.id, 'org_id', c.org_id, 'room_id', 'room.origin', 'kind', 'CRAFT_ITEM',
        'target_item_archetype', c.archetype, 'reward_resource', 'influence', 'reward_amount', 1,
        'expires_cycle', c.expires_cycle))
      AND EXISTS (SELECT 1 FROM public.noema_settled_events AS payment
        WHERE payment.settlement_id = e.settlement_id AND payment.world_id = p_world
          AND payment.event_type = 'BUDGET_CONSUMED' AND payment.sequence = e.sequence - 1
          AND payment.canonical_digest = e.previous_digest
          AND r.outcome->'events' @> jsonb_build_array(jsonb_build_object(
            'event_id', payment.event_id, 'event_type', payment.event_type,
            'sequence', payment.sequence, 'payload', payment.payload))
          AND payment.player_id = c.poster_id AND payment.controller_id = e.controller_id
          AND payment.session_id = e.session_id AND payment.cycle = c.posted_cycle
          AND payment.payload = jsonb_build_object(
            'player_id', c.poster_id, 'cost_paid', jsonb_build_object('compute', 1), 'reason', 'CONTRACT_POST'))
  ), independent AS (
    SELECT DISTINCT ON (poster_id) id, archetype, event_id, canonical_digest, sequence, settlement_id
    FROM grounded
    ORDER BY poster_id, sequence, id
  ), bounded AS (
    SELECT * FROM independent ORDER BY sequence, id LIMIT 8
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'contract_id', id, 'item_archetype', archetype,
    'posted_event_id', event_id, 'posted_event_digest', canonical_digest,
    'posted_sequence', sequence, 'receipt_settlement_id', settlement_id
  ) ORDER BY sequence, id), '[]'::jsonb)
  FROM bounded
$$;

REVOKE ALL ON FUNCTION fixture_commission.annex_contract_demand(text,jsonb,integer,integer)
  FROM PUBLIC, anon, authenticated, service_role;
