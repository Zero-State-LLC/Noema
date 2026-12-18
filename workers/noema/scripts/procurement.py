"""Pure procurement for the isolated two-room annex fixture."""

from hashlib import sha256
import json
import re

SITE = "room.origin"
FOUNDRY = "room.foundry-corridor"
MATERIAL = "FERROUS_ORE"
REQUIRED = 2
HOLD = 16
MAX_GOAL_SEQUENCE_SPAN = 24
SCOPE_FIELDS = ("world_id", "genesis_id", "player_id", "controller_id")
MATERIALS = {"FERROUS_ORE", "SILICA_CELL", "SALVAGE_COMPOSITE"}
GRADES = {"SOUND", "REFINED", "WORN"}


def _count(value):
    return type(value) is int and 0 <= value <= 2**53 - 1


def _identifier(value):
    return isinstance(value, str) and re.fullmatch(r"[a-zA-Z0-9_.:-]{1,128}", value) is not None


def _same_scope(scope, observation, annex):
    return (isinstance(scope, dict) and set(scope) == set(SCOPE_FIELDS)
            and all(_identifier(value) for value in scope.values())
            and re.fullmatch(r"test\.hosted-canonical\.fixture-commission-[a-f0-9]{10}", scope["world_id"])
            and scope["genesis_id"] == "fixture.genesis.annex"
            and all(observation.get(field) == annex.get(field) == scope[field] for field in scope))


def _rows(value, limit):
    if not isinstance(value, list) or len(value) > limit or not all(isinstance(row, dict) for row in value):
        raise ValueError("invalid scoped rows")
    return value


def _inventory(observation):
    budgets = observation["budgets"]
    if not all(_count(budgets.get(field)) for field in ("energy", "compute", "storage")):
        raise ValueError("invalid budget")
    if observation["inventory"] != [] or observation["equipment"] != {} or observation["trades"] != []:
        raise ValueError("unsupported hold allocation")
    buckets = {}
    for lot in _rows(observation["material_lots"], 9):
        material, grade, amount = lot.get("material"), lot.get("grade"), lot.get("amount")
        if (material not in MATERIALS or grade not in GRADES or not _count(amount) or not 0 < amount <= HOLD
                or (material, grade) in buckets):
            raise ValueError("invalid material bucket")
        if material == MATERIAL and grade in ("SOUND", "REFINED") and lot.get("origin_room_id") != FOUNDRY:
            raise ValueError("unverified ferrous source")
        buckets[material, grade] = amount
    if sum(buckets.values()) + budgets["storage"] != HOLD:
        raise ValueError("material hold does not reconcile")
    return budgets, buckets.get((MATERIAL, "SOUND"), 0), buckets.get((MATERIAL, "REFINED"), 0)


def _offer(affordances, action, verb, **fields):
    matches = [row for row in affordances if row.get("action") == action and row.get("verb") == verb
               and all(row.get(name) == value for name, value in fields.items())]
    return matches[0] if len(matches) == 1 and matches[0].get("available") is True else None


def _cost(offer, fields):
    requires = offer.get("requires") if offer else None
    if (isinstance(requires, dict) and set(requires) == set(fields)
            and all(_count(cost) for cost in requires.values())):
        return requires
    return None


def _route(location, affordances, target):
    exits = _rows(location["exits"], 64)
    matches = [row for row in exits if row.get("to_room_id") == target]
    if len(matches) != 1 or matches[0].get("two_way") is not True:
        return None
    route = matches[0]
    direction, exit_id = route.get("direction"), route.get("exit_id")
    if not _identifier(direction):
        return None
    if exit_id is None and sum(row.get("direction") == direction for row in exits) != 1:
        return None
    if exit_id is not None and (not _identifier(exit_id) or sum(row.get("exit_id") == exit_id for row in exits) != 1):
        return None
    cost = _cost(_offer(affordances, "MOVE", "MOVE", target_id=direction), ("energy",))
    if not cost or cost["energy"] not in (1, 2):
        return None
    arguments = {"direction": direction} if exit_id is None else {"exit_id": exit_id}
    return arguments, cost["energy"]


def _harvest(location, affordances, amount):
    candidates = []
    entities = _rows(location["entities"], 128)
    for entity in entities:
        entity_id, stock, condition = entity.get("entity_id"), entity.get("stock_amount"), entity.get("condition")
        if (_identifier(entity_id) and entity.get("stock_resource") == "materials"
                and entity.get("harvestable") is True and _count(stock) and stock >= amount
                and _count(condition) and 50 <= condition <= 100 and entity.get("scar") is not True):
            cost = _cost(_offer(affordances, "HARVEST", "COMMIT", operation="HARVEST", target_id=entity_id),
                         ("energy", "compute"))
            if cost == {"energy": 2, "compute": 1} and sum(row.get("entity_id") == entity_id for row in entities) == 1:
                candidates.append(entity_id)
    return candidates[0] if len(candidates) == 1 else None


def _result(reason, memory, command=None):
    return {"reason": reason, "memory": memory, "intent": command}


def _intent(scope, observation, annex, command, arguments):
    identity = [scope, annex["revision"], observation["sequence"], observation["location"]["room_id"], command, arguments]
    key = "orin.annex.procure." + sha256(json.dumps(identity, sort_keys=True, separators=(",", ":")).encode()).hexdigest()[:32]
    return {
        "command": command, "arguments": arguments, "request_id": key, "idempotency_key": key,
        "world_id": scope["world_id"], "protocol_version": "1",
    }


def _site_need(annex):
    site = annex["site"]
    demand = site["demand"]
    work, coverage = demand["pending_work_orders"], demand["public_rooms_without_ready_workshop"]
    return (site.get("room_id") == SITE and site.get("visible") is True and site.get("co_located") is True
            and site["capacity"].get("annex_available") is True
            and _count(work) and work >= 2 and _count(coverage) and coverage >= 2)


def decide(observation, annex, expected_scope, prior=None):
    """Use two authenticated observations at one sequence, emitting one intent at most."""
    try:
        if not _same_scope(expected_scope, observation, annex):
            return _result("scope_mismatch", prior)
        if (observation.get("identity_schema") != "noema.observation-identity/1" or observation.get("profile") != "hosted"
                or observation.get("protocol") != "agent-protocol/v1" or observation.get("in_world") is not True
                or annex.get("schema") != "annex-initiative-observation/1" or annex.get("role") != "OWNER"
                or annex.get("topology_revision") != 4 or "project" not in annex or annex["project"] is not None
                or "PROJECT_PROPOSE" not in _strings(annex.get("capabilities"))
                or any("next_operation" in view for view in (observation, annex))):
            return _result("outside_procurement_scope", prior)
        seq, revision, cycle = observation.get("sequence"), annex.get("revision"), observation.get("cycle")
        if not all(_count(value) for value in (seq, revision, cycle, annex.get("sequence"))) or seq != annex["sequence"]:
            return _result("incoherent_observations", prior)
        goal_sequence = None
        if prior is not None:
            if prior.get("scope") != expected_scope:
                return _result("memory_scope_mismatch", prior)
            if (not all(_count(prior.get(field)) for field in ("revision", "sequence", "cycle"))
                    or revision <= prior["revision"] or seq <= prior["sequence"] or cycle < prior["cycle"]):
                return _result("stale_observations", prior)
            goal_sequence = prior.get("goal_sequence")
            if goal_sequence is not None and (not _count(goal_sequence) or goal_sequence > prior["sequence"]):
                return _result("invalid_goal_memory", prior)
        budgets, sound, refined = _inventory(observation)
        material = annex["materials"]
        if (material != {"material": MATERIAL, "grade": "REFINED", "required": REQUIRED, "available": refined}
                or not _count(material["available"]) or not _count(material["required"])):
            return _result("unverified_spendable_inventory", prior)
        location = observation["location"]
        room = location["room_id"]
        if room not in (SITE, FOUNDRY):
            return _result("outside_procurement_route", prior)
        memory = {"scope": dict(expected_scope), "sequence": seq, "revision": revision, "cycle": cycle,
                  "goal_sequence": goal_sequence}
        if room == SITE:
            if not _site_need(annex):
                memory["goal_sequence"] = None
                return _result("no_observed_annex_need", memory)
            if refined >= REQUIRED:
                memory["goal_sequence"] = None
                return _result("ready_for_annex_proposal", memory)
            memory["goal_sequence"] = seq
        elif goal_sequence is None or seq - goal_sequence > MAX_GOAL_SEQUENCE_SPAN:
            return _result("no_fresh_procurement_goal", memory)

        affordances = _rows(observation["affordances"], 256)
        route = _route(location, affordances, FOUNDRY if room == SITE else SITE)
        if route is None:
            return _result("no_usable_reversible_route", memory)
        move, move_energy = route
        if refined >= REQUIRED:
            if budgets["energy"] < move_energy:
                return _result("return_energy_unavailable", memory)
            return _result("return_with_refined_ferrous", memory, _intent(expected_scope, observation, annex, "MOVE", move))

        refinements = REQUIRED - refined
        raw_needed = max(0, 2 * refinements - sound)
        energy_needed = 2 + 2 * refinements + (2 if raw_needed else 0)
        compute_needed = refinements + (1 if raw_needed else 0)
        if room == SITE:
            energy_needed += move_energy
        storage_after_available_refines = budgets["storage"] + min(refinements, sound // 2)
        if (budgets["energy"] < energy_needed or budgets["compute"] < compute_needed
                or storage_after_available_refines < raw_needed):
            return _result("insufficient_procurement_budget", memory)
        if room == SITE:
            return _result("seek_observed_foundry_exit", memory, _intent(expected_scope, observation, annex, "MOVE", move))
        if sound >= 2:
            refine = _offer(affordances, "REFINE", "COMMIT", operation="REFINE", material=MATERIAL)
            if _cost(refine, ("energy", "compute")) != {"energy": 2, "compute": 1}:
                return _result("no_usable_refinery", memory)
            arguments = {"operation": "REFINE", "material": MATERIAL}
            return _result("refine_observed_sound_ferrous", memory, _intent(expected_scope, observation, annex, "COMMIT", arguments))
        source = _harvest(location, affordances, raw_needed)
        if source is None:
            return _result("no_unambiguous_sound_ferrous_source", memory)
        arguments = {"operation": "HARVEST", "entity_id": source, "amount": raw_needed}
        return _result("harvest_observed_ferrous", memory, _intent(expected_scope, observation, annex, "COMMIT", arguments))
    except (AttributeError, KeyError, RecursionError, TypeError, ValueError):
        return _result("insufficient_observation_evidence", prior)


def _strings(value):
    if not isinstance(value, list) or len(value) > 16 or not all(isinstance(item, str) for item in value):
        raise ValueError("invalid scoped capabilities")
    return value
