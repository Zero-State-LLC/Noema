"""One durable, scoped resident decision per invocation in the annex fixture."""

from collections import deque
from contextlib import closing
import json
import sys
from uuid import uuid4

from orin_fulfillment_tick import (
    _common_receipt, _counter, _database, _head_matches, _identifier, _json,
    _scope_valid, make_request,
)


OBSERVATION = "annex-maintenance-observation/1"
DENIALS = {
    "repair": {"FIXTURE_REPAIR_MATCHING_LOT_REQUIRED", "FIXTURE_REPAIR_NOT_AVAILABLE"},
    "harvest": {"FIXTURE_HARVEST_SOURCE_NOT_ADMITTED", "FIXTURE_HARVEST_STATE_NOT_ADMITTED"},
}


def observe(scope, request):
    key = "orin.annex.maintenance.read." + uuid4().hex
    reply = request(_json({
        "command": "OBSERVE", "world_id": scope["world_id"], "request_id": key,
        "protocol_version": "1", "arguments": {
            "observation_schema": "noema.hosted-observation/1",
            "fixture_fulfillment_observe": True, "fixture_maintenance_observe": True,
        },
    }))
    if not isinstance(reply, dict) or reply.get("ok") is not True or reply.get("request_id") != key:
        return None
    observation, local = reply.get("observation"), reply.get("fixture_maintenance")
    if (not isinstance(observation, dict) or not isinstance(local, dict)
            or local.get("schema") != OBSERVATION or observation.get("in_world") is not True
            or any(observation.get(field) != value for field, value in scope.items())
            or observation.get("identity_schema") != "noema.observation-identity/1"
            or observation.get("protocol") != "agent-protocol/v1" or observation.get("profile") != "hosted"
            or not _head_matches(reply.get("fixture_expected_head"), scope, observation.get("sequence"))
            or local.get("room_id") != (observation.get("location") or {}).get("room_id")
            or not _identifier(local.get("room_id"))):
        return None
    return observation, local


def paths(graph, source, destination=None):
    """Find a route using previously observed, actually offered transitions."""
    seen, queue = {source}, deque([(source, None)])
    while queue:
        room, first = queue.popleft()
        if room == destination or destination is None and room not in graph:
            return first
        for exit_ in graph.get(room, []):
            target = exit_["to"]
            if target not in seen:
                seen.add(target)
                queue.append((target, first or exit_))
    return None


def available_exits(observation):
    exits = observation["location"].get("exits") or []
    offers = {row.get("target_id") for row in observation.get("affordances") or []
              if row.get("verb") == "MOVE" and row.get("action") == "MOVE" and row.get("available") is True}
    choices = []
    for route in exits[:16]:
        direction, to = route.get("direction"), route.get("to_room_id")
        if direction not in offers or not _identifier(to) or route.get("two_way") is not True:
            continue
        field = "exit_id" if "exit_id" in route else "direction"
        selector = route.get(field)
        if _identifier(selector) and sum(row.get(field) == selector for row in exits) == 1:
            choices.append({"to": to, "direction": direction, "args": {field: selector}})
    return sorted(choices, key=lambda row: (row["to"], row["direction"]))


def repair_offer(service):
    if (isinstance(service, dict) and service.get("material") == "FERROUS_ORE"
            and service.get("grade") == "SOUND" and service.get("amount") == 1
            and (service.get("ready") is True or service.get("can_seek_material") is True)
            and type(service.get("restoration")) is int and 0 < service["restoration"] <= 100
            and isinstance(service.get("item_ids"), list)):
        return service
    return None


def eligible_tool(item, service):
    return (isinstance(item, dict) and item.get("archetype_id") == "arc_welder"
            and item.get("item_id") in service["item_ids"] and _counter(item.get("condition"))
            and _counter(item.get("max_condition"))
            and item["max_condition"] - item["condition"] >= service["restoration"])


def decide(observation, local, state):
    """Choose one offered action and expose only the evidence needed to prove its outcome."""
    room, service = local["room_id"], local.get("repair")
    inventory = {item.get("item_id"): item for item in observation.get("inventory") or []}
    if not state:
        if not repair_offer(service):
            return "idle", None, None
        eligible = [item for item in inventory.values() if eligible_tool(item, service)]
        if not eligible:
            return "idle", None, None
        item = min(eligible, key=lambda row: (row["condition"], row["item_id"]))
        state = {"item": item["item_id"], "service_room": room, "graph": {}, "acquired": False}
    if state.get("terminal"):
        return state["terminal"], state, None
    if len(state["graph"]) >= 8 and room not in state["graph"]:
        return "exhausted", {**state, "terminal": "exhausted"}, None
    state["graph"][room] = available_exits(observation)
    item = inventory.get(state["item"])
    if not item or not _counter(item.get("condition")) or not _counter(item.get("max_condition")):
        return "item_missing", {**state, "terminal": "item_missing"}, None
    if isinstance(service, dict) and service.get("ready") is True and state["item"] in service.get("item_ids", []):
        return "repair", state, {
            "command": "COMMIT", "args": {"operation": "REPAIR", "entity_id": state["item"]},
            "after": min(item["max_condition"], item["condition"] + service["restoration"]),
        }
    if not state["acquired"]:
        sources = local.get("sources")
        if isinstance(sources, list) and len(sources) <= 16:
            for source in sorted(filter(_identifier, sources)):
                entities = [row for row in observation["location"].get("entities") or [] if row.get("entity_id") == source]
                if len(entities) == 1 and _counter(entities[0].get("stock_amount")) and entities[0]["stock_amount"] > 0:
                    return "harvest", state, {
                        "command": "COMMIT", "args": {"operation": "HARVEST", "entity_id": source, "amount": 1},
                        "stock": entities[0]["stock_amount"],
                    }
    destination = state["service_room"] if state["acquired"] else None
    route = paths(state["graph"], room, destination)
    if route:
        return "move", state, {"command": "MOVE", "args": route["args"], "route": route}
    reason = "repair_not_ready" if state["acquired"] else "exhausted"
    return reason, {**state, "terminal": reason}, None


def renew_completed_duty(state, sequence, observation, local):
    """Reopen the same tool only on a later observation of new restorative work."""
    room = state["service_room"]
    if not _counter(observation.get("sequence")) or observation["sequence"] <= sequence or local["room_id"] != room:
        return None
    service = repair_offer(local.get("repair"))
    if service is None:
        return None
    items = [item for item in observation.get("inventory") or [] if item.get("item_id") == state["item"]]
    if len(items) != 1 or not eligible_tool(items[0], service) or items[0]["condition"] >= state["completed_condition"]:
        return None
    return {"item": state["item"], "service_room": room, "graph": {}, "acquired": False}


def confirmed(reply, packet, witness, scope):
    common = _common_receipt(reply, packet, {"observation": witness["before"]}, scope)
    if common is None:
        return None
    after, raw_events, sequence = common
    operation = witness["operation"]
    public = raw_events[:{"move": 1, "harvest": 3, "repair": 2}[operation]]
    kinds = [event["event_type"] for event in public]
    payloads = [event["payload"] for event in public]
    intent, before = witness["intent"], witness["before"]
    args, player = packet["arguments"], scope["player_id"]
    if operation == "move":
        route = intent["route"]
        if (len(raw_events) == 1 and kinds == ["MOVE"] and payloads[0].get("player_id") == player
                and payloads[0].get("from") == before["location"]["room_id"]
                and payloads[0].get("to") == route["to"] == after["location"]["room_id"]
                and payloads[0].get("direction") == route["direction"]):
            return sequence
    elif operation == "harvest":
        if (len(raw_events) == 4 and kinds == ["BUDGET_CONSUMED", "RESOURCE_TRANSFER", "ENTITY_UPDATE"]
                and payloads[0] == {"player_id": player, "reason": "HARVEST", "cost_paid": {"energy": 2, "compute": 1}}
                and payloads[1] == {"kind": "harvest", "from_id": args["entity_id"], "to_id": player,
                                    "resource": "materials", "amount": 1, "grade": "SOUND"}
                and payloads[2] == {"entity_id": args["entity_id"], "field": "stock_amount",
                                    "to": intent["stock"] - 1, "operation": "HARVEST"}
                and after["location"]["room_id"] == before["location"]["room_id"]
                and after["budgets"]["energy"] == before["budgets"]["energy"] - 2
                and after["budgets"]["compute"] == before["budgets"]["compute"] - 1
                and after["budgets"]["storage"] == before["budgets"]["storage"] - 1):
            return sequence
    elif operation == "repair":
        items = [item for item in after.get("inventory") or [] if item.get("item_id") == args["entity_id"]]
        if (len(raw_events) == 3 and kinds == ["BUDGET_CONSUMED", "ENTITY_UPDATE"]
                and payloads[0] == {"player_id": player, "reason": "REPAIR_ITEM",
                                    "cost_paid": {"energy": 2, "compute": 1, "storage": 1}}
                and payloads[1] == {"entity_id": args["entity_id"], "set": {"condition": intent["after"]}, "unset": []}
                and len(items) == 1 and items[0].get("condition") == intent["after"]
                and after["budgets"]["energy"] == before["budgets"]["energy"] - 2
                and after["budgets"]["compute"] == before["budgets"]["compute"] - 1
                and after["budgets"]["storage"] == before["budgets"]["storage"] + 1):
            return sequence
    return None


def tick(path, scope, request):
    if not _scope_valid(scope):
        return {"status": "scope_refused"}
    with closing(_database(path)) as db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT scope,memory,wire,settled_sequence FROM fulfillment_outbox WHERE singleton=1").fetchone()
        if row and row[0] != _json(scope):
            return {"status": "scope_refused"}
        if row and row[2]:
            return {"status": "pending"}
        state = json.loads(row[1]) if row and row[1] else None
        completed = state and state.get("terminal") == "completed"
        can_renew = completed and _counter(state.get("completed_condition")) and _counter(row[3])
        if state and state.get("terminal") and not can_renew:
            return {"status": state["terminal"]}
        projection = observe(scope, request)
        if not projection:
            return {"status": "observation_unavailable"}
        observation, local = projection
        if can_renew:
            state = renew_completed_duty(state, row[3], observation, local)
            if state is None:
                return {"status": "completed"}
        operation, state, intent = decide(observation, local, state)
        if intent is None:
            if state:
                db.execute("INSERT OR REPLACE INTO fulfillment_outbox(singleton,scope,memory) VALUES (1,?,?)",
                           (_json(scope), _json(state)))
                db.commit()
            return {"status": operation}
        key = "orin.annex.maintenance." + uuid4().hex
        packet = {"command": intent["command"], "arguments": intent["args"], "world_id": scope["world_id"],
                  "protocol_version": "1", "request_id": key, "idempotency_key": key}
        witness = {"before": {
            "sequence": observation["sequence"], "cycle": observation["cycle"],
            "location": {"room_id": observation["location"]["room_id"]},
            "budgets": {name: observation["budgets"][name] for name in ("energy", "compute", "storage")},
        }, "intent": intent, "operation": operation}
        wire = _json(packet)
        db.execute("INSERT OR REPLACE INTO fulfillment_outbox(singleton,scope,memory,wire,witness) VALUES (1,?,?,?,?)",
                   (_json(scope), _json(state), wire, _json(witness)))
        db.commit()
        reply = request(wire)
        try:
            sequence = confirmed(reply, packet, witness, scope)
        except (AttributeError, IndexError, KeyError, TypeError, ValueError):
            return {"status": "pending"}
        if sequence is None:
            if not (isinstance(reply, dict) and reply.get("request_id") == key and reply.get("ok") is False
                    and isinstance(reply.get("error"), dict) and reply["error"].get("code") in DENIALS.get(operation, ())
                    and not reply.get("events") and not reply.get("settled")):
                return {"status": "pending"}
            state["terminal"] = "denied"
            state["terminal_reason"] = reply["error"]["code"]
        elif operation == "harvest":
            state["acquired"] = True
        elif operation == "repair":
            state["terminal"] = "completed"
            state["completed_condition"] = intent["after"]
        db.execute("UPDATE fulfillment_outbox SET memory=?,wire=NULL,witness=NULL,settled_sequence=? WHERE singleton=1 AND wire=?",
                   (_json(state), sequence, wire))
        db.commit()
        return {"status": state.get("terminal", "accepted"), "operation": operation, "request_id": key}


if __name__ == "__main__":
    try:
        config = json.load(sys.stdin)
        print(_json(tick(config["db"], config["expected_scope"],
                         make_request(config["url"], config["access_token"], config["seal"]))))
    except (AttributeError, KeyError, OSError, TypeError, ValueError):
        print("maintenance_runtime_error", file=sys.stderr)
        raise SystemExit(1)
