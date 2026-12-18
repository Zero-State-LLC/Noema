"""Select and fulfill one observed cargo-rig order in the isolated annex world."""

from hashlib import sha256
import json
import re

ORIGIN = "room.origin"
FOUNDRY = "room.foundry-corridor"
ANNEX = "room.annex.1"
RECIPE = "cargo_rig"
ORE = "FERROUS_ORE"
SALVAGE = "SALVAGE_COMPOSITE"
SCOPE = ("world_id", "genesis_id", "player_id", "controller_id")
GOAL_SPAN = 32


def _id(value):
    return isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_.:-]{1,128}", value) is not None


def _count(value):
    return type(value) is int and 0 <= value <= 2**53 - 1


def _scope(scope):
    return (isinstance(scope, dict) and set(scope) == set(SCOPE) and all(_id(value) for value in scope.values())
            and re.fullmatch(r"test\.hosted-canonical\.fixture-commission-[a-f0-9]{10}", scope["world_id"])
            and scope["genesis_id"] == "fixture.genesis.annex")


def _rows(value, limit):
    if not isinstance(value, list) or len(value) > limit or not all(isinstance(row, dict) for row in value):
        raise ValueError("invalid projection rows")
    return value


def _offers(view, operation, verb="COMMIT", **fields):
    return [row for row in _rows(view["affordances"], 256)
            if row.get("action") == operation and row.get("verb") == verb
            and (verb == "MOVE" or row.get("operation") == operation)
            and all(row.get(field) == value for field, value in fields.items())]


def _action_offer(view, operation, **fields):
    matches = _offers(view, operation, **fields)
    return matches[0] if len(matches) == 1 and matches[0].get("available") is True else None


def _orders(view):
    orders = []
    for row in _rows(view["open_contracts"], 128):
        key, org, expires = row.get("contract_id"), row.get("org_id"), row.get("expires_cycle")
        if (not _id(key) or not _id(org) or not _count(expires) or expires < view["cycle"]
                or row.get("room_id") != ORIGIN or row.get("kind") != "CRAFT_ITEM"
                or row.get("target_item_archetype") != RECIPE or row.get("reward_resource") != "influence"
                or type(row.get("reward_amount")) is not int or row["reward_amount"] != 1):
            continue
        offers = _offers(view, "CONTRACT_FULFILL", target_id=key, org_id=org,
                         target_item_archetype=RECIPE, resource="influence")
        # The Worker omits the offer for the poster. An unavailable offer from
        # the same menu is expected before a suitable rig has been crafted.
        if len(offers) == 1 and type(offers[0].get("available")) is bool:
            orders.append({"contract_id": key, "org_id": org, "expires_cycle": expires, "reward_amount": 1})
    return orders if len({order["contract_id"] for order in orders}) == len(orders) else []


def _move(view, target, *, exact):
    exits = _rows(view["location"]["exits"], 64)
    routes = [route for route in exits if route.get("to_room_id") == target and route.get("two_way") is True]
    if len(routes) != 1:
        return None
    route = routes[0]
    direction, exit_id = route.get("direction"), route.get("exit_id")
    if not _id(direction):
        return None
    if exact:
        if not _id(exit_id) or sum(row.get("exit_id") == exit_id for row in exits) != 1:
            return None
    elif exit_id is not None or sum(row.get("direction") == direction for row in exits) != 1:
        return None
    # The Worker publishes direction-level costs even for exact-ID routes.
    # Require all projected offers in that direction to agree on usability.
    offers = _offers(view, "MOVE", "MOVE", target_id=direction)
    if not offers or any(row.get("available") is not True or row.get("requires") != offers[0].get("requires")
                         for row in offers):
        return None
    cost = offers[0].get("requires")
    if cost not in ({"energy": 1}, {"energy": 2}) or view["budgets"]["energy"] < cost["energy"]:
        return None
    return {"exit_id": exit_id} if exact else {"direction": direction}


def _harvest(view, amount):
    entities = _rows(view["location"]["entities"], 128)
    targets = []
    for row in entities:
        target, stock, condition = row.get("entity_id"), row.get("stock_amount"), row.get("condition", 100)
        if (not _id(target) or row.get("harvestable") is not True or row.get("stock_resource") != "materials"
                or row.get("scar") is True or not _count(stock) or stock < amount
                or not _count(condition) or not 50 <= condition <= 100
                or sum(entity.get("entity_id") == target for entity in entities) != 1):
            continue
        offer = _action_offer(view, "HARVEST", target_id=target)
        if offer and offer.get("requires") == {"energy": 2, "compute": 1}:
            targets.append(target)
    return {"operation": "HARVEST", "entity_id": targets[0], "amount": amount} if len(targets) == 1 else None


def _materials(view):
    totals = {ORE: 0, SALVAGE: 0}
    for lot in _rows(view["material_lots"], 2):
        material, amount = lot.get("material"), lot.get("amount")
        if (material not in totals or totals[material] or not _count(amount) or not 1 <= amount <= 2
                or lot.get("grade") != "SOUND"
                or lot.get("origin_room_id") != (FOUNDRY if material == ORE else ORIGIN)):
            raise ValueError("unsupported recipe cargo")
        totals[material] = amount
    return totals


def _rig(view, item_id):
    inventory = _rows(view["inventory"], 16)
    if len(inventory) != 1:
        return None
    rig = inventory[0]
    if (rig.get("item_id") != item_id or rig.get("archetype_id") != RECIPE
            or rig.get("quality") != "STANDARD" or not _count(rig.get("condition"))
            or not _count(rig.get("max_condition")) or not 80 <= rig["condition"] <= rig["max_condition"] <= 120
            or rig.get("bulk") != 2 or rig.get("equipped_bulk") != 1):
        return None
    slot = rig.get("equipped_slot")
    equipment = view["equipment"]
    if slot == "RIG_SLOT":
        recorded = equipment.get("RIG_SLOT")
        if set(equipment) != {"RIG_SLOT"} or not isinstance(recorded, dict) or recorded.get("item_id") != item_id:
            return None
    elif slot is not None or equipment != {}:
        return None
    return rig


def _order_valid(order):
    return (isinstance(order, dict) and set(order) == {"contract_id", "org_id", "expires_cycle", "reward_amount"}
            and _id(order["contract_id"]) and _id(order["org_id"]) and _count(order["expires_cycle"])
            and _count(order["reward_amount"]) and order["reward_amount"] == 1)


def _result(reason, memory, command=None, arguments=None):
    intent = None
    if arguments:
        scope = memory["scope"]
        basis = [scope, memory["sequence"], memory["order"]["contract_id"], command, arguments]
        digest = sha256(json.dumps(basis, sort_keys=True, separators=(",", ":")).encode()).hexdigest()[:32]
        key = "orin.annex.fulfill." + digest
        intent = {"world_id": scope["world_id"], "protocol_version": "1", "request_id": key,
                  "idempotency_key": key, "command": command, "arguments": arguments}
    return {"reason": reason, "memory": memory, "intent": intent}


def decide(observation, expected_scope, prior=None):
    """Decide one ordinary action from the current authenticated local view."""
    try:
        if not _scope(expected_scope) or any(observation.get(field) != expected_scope[field] for field in SCOPE):
            return _result("scope_mismatch", prior)
        if (observation.get("identity_schema") != "noema.observation-identity/1" or observation.get("profile") != "hosted"
                or observation.get("protocol") != "agent-protocol/v1" or observation.get("in_world") is not True
                or "next_operation" in observation):
            return _result("invalid_observation", prior)
        seq, cycle = observation.get("sequence"), observation.get("cycle")
        if not _count(seq) or not _count(cycle):
            return _result("invalid_observation", prior)
        completed_order_id = None
        if prior is not None:
            if prior.get("scope") != expected_scope:
                return _result("memory_scope_mismatch", prior)
            if (not _count(prior.get("sequence")) or not _count(prior.get("cycle"))
                    or not _count(prior.get("settled_sequence")) or seq < prior["settled_sequence"] or cycle < prior["cycle"]):
                return _result("stale_observation", prior)
            if prior.get("fulfilled") is True:
                if not _order_valid(prior.get("order")) or not _id(prior.get("item_id")):
                    return _result("invalid_order_memory", prior)
                if seq == prior["settled_sequence"]:
                    return _result("fulfilled_contract", prior)
                completed_order_id = prior["order"]["contract_id"]
            elif seq <= prior["sequence"]:
                return _result("stale_observation", prior)
        room = observation["location"]["room_id"]
        if room not in (ORIGIN, FOUNDRY, ANNEX) or observation["trades"] != []:
            return _result("outside_fulfillment_scope", prior)
        budgets = observation["budgets"]
        if not all(_count(budgets.get(field)) for field in ("energy", "compute", "storage", "influence")):
            return _result("invalid_observation", prior)
        active = prior if completed_order_id is None and prior is not None else {}
        order = active.get("order")
        item_id = active.get("item_id")
        started = active.get("started_sequence")
        if order is not None and (not _order_valid(order) or not _count(started) or started > seq):
            return _result("invalid_order_memory", prior)
        if item_id is not None and (not _id(item_id) or order is None):
            return _result("invalid_order_memory", prior)
        if order is None:
            orders = _orders(observation) if room == ORIGIN else []
            orders = [offer for offer in orders if offer["contract_id"] != completed_order_id]
            if not orders or budgets["influence"] >= 100:
                return _result("fulfilled_contract" if completed_order_id else "no_eligible_local_rig_order", prior)
            order = min(orders, key=lambda row: (row["expires_cycle"], row["contract_id"]))
            started = seq
        memory = {"scope": dict(expected_scope), "sequence": seq, "cycle": cycle, "order": order,
                  "started_sequence": started, "item_id": item_id, "settled_sequence": prior["settled_sequence"] if prior else 0,
                  "fulfilled": False, "basis": {field: budgets[field] for field in ("energy", "compute", "storage", "influence")}}
        if seq - started > GOAL_SPAN or cycle > order["expires_cycle"]:
            return _result("rig_order_expired", memory)
        if room == ORIGIN and order not in _orders(observation):
            return _result("rig_order_not_open_here", memory)
        if item_id is not None:
            return _deliver(observation, memory)
        return _produce(observation, memory)
    except (AttributeError, KeyError, RecursionError, TypeError, ValueError):
        return _result("insufficient_observation_evidence", prior)


def _produce(view, memory):
    if view["inventory"] != [] or view["equipment"] != {}:
        return _result("unbound_carried_item", memory)
    room, budgets = view["location"]["room_id"], view["budgets"]
    totals = _materials(view)
    if budgets["storage"] + sum(totals.values()) != 16:
        return _result("inconsistent_recipe_cargo", memory)
    ore, salvage = 2 - totals[ORE], 2 - totals[SALVAGE]
    if room == ANNEX:
        craft = _action_offer(view, "CRAFT", recipe_id=RECIPE)
        if (ore or salvage or budgets["influence"] >= 100 or not craft or craft.get("material_deficits", []) != []
                or craft.get("requires") != {"energy": 4, "compute": 2}
                or budgets["energy"] < 6 or budgets["compute"] < 2 or not _move(view, ORIGIN, exact=True)):
            return _result("no_usable_annex_recipe", memory)
        return _result("craft_bound_rig_order", memory, "COMMIT", {"operation": "CRAFT", "recipe_id": RECIPE})

    if room == ORIGIN:
        if not _move(view, ANNEX, exact=True):
            return _result("no_usable_recipe_route", memory)
        if ore and not _move(view, FOUNDRY, exact=False):
            return _result("no_usable_foundry_route", memory)

    remaining_harvests = bool(ore) + bool(salvage)
    travel = 4 + (2 if room == FOUNDRY else 4 if ore else 0)
    if budgets["influence"] + remaining_harvests >= 100:
        return _result("rig_order_reward_would_be_clipped", memory)
    if budgets["energy"] < 4 + (2 * remaining_harvests) + travel or budgets["compute"] < 2 + remaining_harvests:
        return _result("insufficient_recipe_budget", memory)
    if room == FOUNDRY and ore or room == ORIGIN and salvage:
        if room == FOUNDRY and not _move(view, ORIGIN, exact=False):
            return _result("no_usable_foundry_return", memory)
        amount = ore if room == FOUNDRY else salvage
        command = _harvest(view, amount)
        return _result("harvest_recipe_cargo" if command else "no_unambiguous_recipe_source", memory, "COMMIT", command)
    target = ORIGIN if room == FOUNDRY else FOUNDRY if ore else ANNEX
    command = _move(view, target, exact=target == ANNEX)
    return _result("move_for_rig_order" if command else "no_usable_recipe_route", memory, "MOVE", command)


def _deliver(view, memory):
    item_id, order = memory["item_id"], memory["order"]
    rig = _rig(view, item_id)
    if not rig or view["material_lots"] != []:
        return _result("bound_rig_not_uniquely_carried", memory)
    room = view["location"]["room_id"]
    if room not in (ANNEX, ORIGIN):
        return _result("outside_delivery_room", memory)
    if rig.get("equipped_slot") == "RIG_SLOT":
        offer = _action_offer(view, "UNEQUIP", target_id=item_id, item_id=item_id, slot="RIG_SLOT")
        if not offer or view["budgets"]["storage"] < 7:
            return _result("bound_rig_cannot_be_unequipped", memory)
        return _result("unequip_bound_rig", memory, "COMMIT", {"operation": "UNEQUIP", "item_id": item_id})
    if room == ANNEX:
        command = _move(view, ORIGIN, exact=True)
        return _result("return_bound_rig" if command else "no_usable_annex_return", memory, "MOVE", command)
    offer = _action_offer(view, "CONTRACT_FULFILL", target_id=order["contract_id"], org_id=order["org_id"],
                          target_item_archetype=RECIPE, resource="influence")
    if not offer or view["budgets"]["influence"] >= 100:
        return _result("no_usable_rig_delivery_offer", memory)
    return _result("deliver_bound_rig", memory, "COMMIT",
                   {"operation": "CONTRACT_FULFILL", "contract_id": order["contract_id"]})


def _budget_effect(before, after, **changes):
    return all(_count(after.get(field)) and after[field] == value + changes.get(field, 0)
               for field, value in before.items())


def _craft_witness(observation, events, memory, player_id):
    payment, created = events[0]["payload"], events[1]["payload"]
    item_id = created["entity_id"]
    properties, state = created["properties"], created["state"]
    if (memory["item_id"] is not None or [event["event_type"] for event in events] != ["BUDGET_CONSUMED", "ENTITY_CREATE"]
            or payment != {"player_id": player_id, "reason": "CRAFT", "cost_paid": {"energy": 4, "compute": 2}}
            or not _id(item_id) or created["entity_type"] != "OBJECT" or created["owner_id"] != player_id
            or created["location"] != {"kind": "CONTAINER", "container_entity_id": player_id}
            or properties["creator_id"] != player_id or properties["origin_room_id"] != ANNEX
            or properties["archetype"] != RECIPE or properties.get("makeshift", False) is not False
            or properties["forged_cycle"] != memory["cycle"] or state["equipped_slot"] != "RIG_SLOT"
            or observation["location"]["room_id"] != ANNEX or observation["material_lots"] != []
            or not _budget_effect(memory["basis"], observation["budgets"], energy=-4, compute=-2, storage=9)):
        return None
    rig = _rig(observation, item_id)
    if (not rig or rig["quality"] != properties["quality"] or rig["condition"] != state["condition"]
            or rig["max_condition"] != state["max_condition"] or rig["equipped_slot"] != state["equipped_slot"]):
        return None
    return item_id


def _delivery_witness(observation, events, memory, player_id):
    order = memory["order"]
    org, contract, item_id = order["org_id"], order["contract_id"], memory["item_id"]
    return (
        _id(item_id) and [event["event_type"] for event in events] == ["ENTITY_UPDATE", "RESOURCE_TRANSFER"]
        and events[0]["payload"] == {"entity_id": item_id, "set": {"owner_id": org, "steward_id": org,
                                      "location": {"kind": "ROOM", "room_id": ORIGIN}}, "unset": []}
        and events[1]["payload"] == {"transfer_id": "contract." + contract, "from_id": org, "to_id": player_id,
                                     "resource": "influence", "amount": order["reward_amount"]}
        and observation["location"]["room_id"] == ORIGIN and observation["inventory"] == []
        and observation["equipment"] == {} and observation["material_lots"] == []
        and not any(row.get("contract_id") == contract for row in _rows(observation["open_contracts"], 128))
        and _budget_effect(memory["basis"], observation["budgets"], storage=2, influence=order["reward_amount"])
    )


def reconcile(memory, intent, receipt, expected_scope):
    """Advance the item binding or terminal state only on its exact scoped receipt."""
    try:
        if (not _scope(expected_scope) or memory.get("scope") != expected_scope or memory.get("fulfilled") is not False
                or not _order_valid(memory.get("order")) or not _count(memory.get("sequence"))):
            return None
        operation = intent["arguments"]["operation"]
        if operation == "CRAFT":
            args = {"operation": "CRAFT", "recipe_id": RECIPE}
        elif operation == "CONTRACT_FULFILL":
            args = {"operation": "CONTRACT_FULFILL", "contract_id": memory["order"]["contract_id"]}
        else:
            return None
        expected = _result(None, memory, "COMMIT", args)["intent"]
        if (intent != expected or receipt.get("ok") is not True or receipt.get("settled") is not True
                or receipt.get("request_id") != expected["request_id"]):
            return None
        provenance, observation, events = receipt["provenance"], receipt["observation"], _rows(receipt["events"], 2)
        if (len(events) != 2 or any(provenance.get(field) != expected_scope[field] for field in ("player_id", "controller_id"))
                or observation.get("player_id") != expected_scope["player_id"]
                or any(field in observation and observation[field] != expected_scope[field] for field in SCOPE)
                or observation.get("in_world") is not True or observation.get("cycle") != memory["cycle"]
                or not _count(observation.get("sequence")) or observation["sequence"] != memory["sequence"] + 2
                or any(not _id(event.get("event_id")) or not _count(event.get("sequence"))
                       or event["sequence"] != memory["sequence"] + offset for offset, event in enumerate(events, 1))
                or events[0]["event_id"] == events[1]["event_id"]):
            return None
        player_id = expected_scope["player_id"]
        if operation == "CRAFT":
            item_id = _craft_witness(observation, events, memory, player_id)
            if item_id is None:
                return None
            return {**memory, "item_id": item_id, "settled_sequence": observation["sequence"]}
        if _delivery_witness(observation, events, memory, player_id):
            return {**memory, "fulfilled": True, "settled_sequence": observation["sequence"]}
    except (AttributeError, KeyError, RecursionError, TypeError, ValueError):
        return None
    return None
