"""Durable, single-step signed fulfillment driver for the isolated annex fixture."""

from contextlib import closing
from http.client import HTTPException
import json
import os
from pathlib import Path
import re
import sqlite3
import stat
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener
from uuid import uuid4

from fulfillment import decide, reconcile


COMMAND = "/v1/command"
MAX_BYTES = 256 * 1024
KEY = re.compile(r"orin\.annex\.fulfill\.[a-f0-9]{32}")
IDENTIFIER = re.compile(r"[A-Za-z0-9_.:-]{1,128}")
WORLD = re.compile(r"test\.hosted-canonical\.fixture-commission-[a-f0-9]{10}")
SCOPE_FIELDS = ("world_id", "genesis_id", "player_id", "controller_id")
HEAD_FIELDS = set(SCOPE_FIELDS) | {"revision", "sequence"}
HEAD_REFUSED = "FIXTURE_FULFILLMENT_HEAD_REFUSED"


class TickError(ValueError):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _json(value):
    return json.dumps(value, separators=(",", ":"), sort_keys=True, allow_nan=False)


def _counter(value):
    return type(value) is int and 0 <= value <= 2**53 - 1


def _scope_valid(scope):
    return (isinstance(scope, dict) and set(scope) == set(SCOPE_FIELDS)
            and all(isinstance(value, str) and IDENTIFIER.fullmatch(value) for value in scope.values())
            and WORLD.fullmatch(scope["world_id"]) is not None
            and scope["genesis_id"] == "fixture.genesis.annex")


def make_request(url, token, seal):
    """Return the fixture-only signed transport; no redirects, proxies or credentials cross origins."""
    try:
        origin = urlsplit(url)
        port = origin.port
    except (AttributeError, TypeError, ValueError) as error:
        raise TickError("invalid_loopback_origin") from error
    if (origin.scheme != "http" or origin.hostname != "127.0.0.1" or not port
            or origin.netloc != f"127.0.0.1:{port}" or origin.path not in ("", "/")
            or origin.query or origin.fragment):
        raise TickError("invalid_loopback_origin")
    if not all(isinstance(value, str) and re.fullmatch(r"[!-~]{1,8192}", value) for value in (token, seal)):
        raise TickError("invalid_fixture_credentials")
    opener = build_opener(ProxyHandler({}), NoRedirect())
    headers = {"Authorization": "Bearer " + token, "X-Noema-Seal": seal,
               "Accept": "application/json", "Cache-Control": "no-store"}

    def request(wire):
        if not isinstance(wire, str):
            raise TickError("invalid_command_wire")
        req = Request(f"http://127.0.0.1:{port}{COMMAND}", data=wire.encode(), method="POST",
                      headers={**headers, "Content-Type": "application/json"})
        try:
            with opener.open(req, timeout=8) as response:
                if response.status != 200 or response.headers.get_content_type() != "application/json":
                    return None
                raw = response.read(MAX_BYTES + 1)
                if len(raw) > MAX_BYTES:
                    return None
                decoded = json.loads(raw)
                return decoded if isinstance(decoded, dict) else None
        except HTTPError as error:
            error.close()
            return None
        except (URLError, OSError, ValueError, RecursionError, HTTPException):
            return None

    return request


def _database(path):
    fd = os.open(path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
            raise TickError("unprivate_outbox")
    finally:
        os.close(fd)
    connection = sqlite3.connect(path, timeout=20)
    try:
        connection.execute("PRAGMA synchronous = FULL")
        connection.execute("""
            CREATE TABLE IF NOT EXISTS fulfillment_outbox (
                singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
                scope TEXT NOT NULL, memory TEXT, wire TEXT, witness TEXT, settled_sequence INTEGER,
                CHECK ((wire IS NULL) = (witness IS NULL))
            )
        """)
    except Exception:
        connection.close()
        raise
    return connection


def _head_matches(head, scope, sequence=None):
    return (isinstance(head, dict) and set(head) == HEAD_FIELDS
            and all(head[field] == scope[field] for field in SCOPE_FIELDS)
            and _counter(head["revision"]) and head["revision"] > 0
            and _counter(head["sequence"]) and head["sequence"] <= 2**31 - 1
            and (sequence is None or head["sequence"] == sequence))


def _observe(scope, request):
    key = "orin.annex.observe." + uuid4().hex
    packet = {"command": "OBSERVE", "arguments": {
        "observation_schema": "noema.hosted-observation/1", "fixture_fulfillment_observe": True,
    },
              "world_id": scope["world_id"],
              "request_id": key, "protocol_version": "1"}
    reply = request(_json(packet))
    observation = reply.get("observation") if isinstance(reply, dict) and reply.get("ok") is True else None
    if (not isinstance(observation, dict) or reply.get("request_id") != key
            or observation.get("world_id") != scope["world_id"]
            or observation.get("player_id") != scope["player_id"]
            or observation.get("controller_id") != scope["controller_id"]
            or observation.get("genesis_id") != scope["genesis_id"]
            or observation.get("identity_schema") != "noema.observation-identity/1"
            or observation.get("profile") != "hosted" or observation.get("protocol") != "agent-protocol/v1"
            or not _counter(observation.get("sequence")) or not _counter(observation.get("cycle"))
            or not _head_matches(reply.get("fixture_expected_head"), scope, observation.get("sequence"))):
        return None, None
    return observation, reply["fixture_expected_head"]


def _operation(packet, scope, *, planned=False):
    if (not isinstance(packet, dict) or set(packet) != {"world_id", "request_id", "idempotency_key", "protocol_version", "command", "arguments"}
            or packet["world_id"] != scope["world_id"] or packet["protocol_version"] != "1"
            or not isinstance(packet["idempotency_key"], str) or KEY.fullmatch(packet["idempotency_key"]) is None
            or packet["request_id"] != packet["idempotency_key"] or not isinstance(packet["arguments"], dict)):
        raise TickError("invalid_outbox_intent")
    command, args = packet["command"], packet["arguments"]
    if command == "MOVE" and set(args) in ({"direction"}, {"exit_id"}) and isinstance(next(iter(args.values())), str):
        return "MOVE"
    if command != "COMMIT" or not isinstance(args.get("operation"), str):
        raise TickError("invalid_outbox_intent")
    operation = args["operation"]
    if operation == "HARVEST" and set(args) == {"operation", "entity_id", "amount"} and _identifier(args["entity_id"]) and type(args["amount"]) is int and 1 <= args["amount"] <= 8:
        return operation
    if operation == "CRAFT" and set(args) == {"operation", "recipe_id"} and args["recipe_id"] == "cargo_rig":
        return operation
    if operation == "UNEQUIP" and set(args) == {"operation", "item_id"} and _identifier(args["item_id"]):
        return operation
    if operation == "CONTRACT_FULFILL":
        expected = {"operation", "contract_id"}
        if not planned:
            expected.add("fixture_expected_head")
        if (set(args) == expected and _identifier(args["contract_id"])
                and (planned or _head_matches(args["fixture_expected_head"], scope))):
            return operation
    raise TickError("invalid_outbox_intent")


def _identifier(value):
    return isinstance(value, str) and IDENTIFIER.fullmatch(value) is not None


def _lots(rows):
    if not isinstance(rows, list) or len(rows) > 32:
        raise ValueError("invalid material lots")
    lots = {}
    for lot in rows:
        if not isinstance(lot, dict):
            raise ValueError("invalid material lot")
        key = (lot.get("material"), lot.get("grade"), lot.get("origin_room_id", ""))
        amount = lot.get("amount")
        if (not all(isinstance(v, str) for v in key) or key in lots or not _counter(amount) or amount == 0):
            raise ValueError("invalid material lot")
        lots[key] = amount
    return lots


def _harvest_delta(before, after, amount):
    source_room = before.get("location", {}).get("room_id")
    material = {"room.foundry-corridor": "FERROUS_ORE", "room.origin": "SALVAGE_COMPOSITE"}.get(source_room)
    if material is None:
        return False
    old, new = _lots(before.get("material_lots", [])), _lots(after.get("material_lots", []))
    expected = dict(old)
    key = (material, "SOUND", source_room)
    expected[key] = expected.get(key, 0) + amount
    return new == expected


def _witness(operation, packet, observation, memory):
    witness = {"observation": observation}
    args = packet["arguments"]
    if operation == "MOVE":
        location = observation.get("location") or {}
        field, choice = next(iter(args.items()))
        exits = [row for row in location.get("exits", []) if row.get(field) == choice]
        if len(exits) != 1:
            raise TickError("intent_route_not_observed")
        route = exits[0]
        offers = [row for row in observation.get("affordances", []) if row.get("action") == "MOVE"
                  and row.get("verb") == "MOVE" and row.get("target_id") == route.get("direction")
                  and row.get("available") is True and isinstance(row.get("requires"), dict)
                  and set(row["requires"]) == {"energy"} and _counter(row["requires"]["energy"])]
        all_direction_offers = [row for row in observation.get("affordances", []) if row.get("action") == "MOVE"
                                and row.get("verb") == "MOVE" and row.get("target_id") == route.get("direction")]
        if (not offers or len(offers) != len(all_direction_offers)
                or any(row.get("requires") != offers[0].get("requires") for row in all_direction_offers)):
            raise TickError("intent_move_not_afforded")
        witness["route"] = {"from": location.get("room_id"), "to": route.get("to_room_id"),
                            "direction": route.get("direction"), "energy": offers[0]["requires"]["energy"]}
    if operation == "HARVEST":
        candidates = [row for row in observation.get("location", {}).get("entities", [])
                      if row.get("entity_id") == packet["arguments"]["entity_id"]]
        if len(candidates) != 1 or not _counter(candidates[0].get("stock_amount")):
            raise TickError("intent_harvest_source_not_observed")
        witness["stock"] = candidates[0]["stock_amount"]
    if operation in ("CRAFT", "UNEQUIP", "CONTRACT_FULFILL"):
        witness["memory"] = memory
    return witness


def _common_receipt(receipt, packet, witness, scope):
    if (not isinstance(receipt, dict) or receipt.get("ok") is not True or receipt.get("settled") is not True
            or receipt.get("request_id") != packet["request_id"]):
        return None
    try:
        provenance, observation, events = receipt["provenance"], receipt["observation"], receipt["events"]
        before = witness["observation"]
        if (not isinstance(provenance, dict) or provenance.get("player_id") != scope["player_id"]
                or provenance.get("controller_id") != scope["controller_id"] or not isinstance(observation, dict)
                or observation.get("player_id") != scope["player_id"]
                or ("world_id" in observation and observation["world_id"] != scope["world_id"])
                or observation.get("controller_id", scope["controller_id"]) != scope["controller_id"]
                or ("genesis_id" in observation and observation["genesis_id"] != scope["genesis_id"])
                or observation.get("identity_schema", "noema.observation-identity/1") != "noema.observation-identity/1"
                or observation.get("profile", "hosted") != "hosted"
                or observation.get("protocol", "agent-protocol/v1") != "agent-protocol/v1"
                or observation.get("cycle") != before.get("cycle") or observation.get("in_world") is not True
                or not isinstance(events, list) or not 1 <= len(events) <= 5):
            return None
        sequence = before["sequence"] + len(events)
        if (observation.get("sequence") != sequence
                or any(not isinstance(event, dict) or not _counter(event.get("sequence"))
                       or event["sequence"] != before["sequence"] + index
                       or not _identifier(event.get("event_id")) or not isinstance(event.get("event_type"), str)
                       or not isinstance(event.get("payload"), dict) for index, event in enumerate(events, 1))
                or len({event["event_id"] for event in events}) != len(events)):
            return None
        return observation, events, sequence
    except (AttributeError, IndexError, KeyError, TypeError):
        return None


def _confirmed(receipt, packet, operation, witness, scope, memory):
    common = _common_receipt(receipt, packet, witness, scope)
    if common is None:
        return None, None
    observation, events, sequence = common
    before = witness["observation"]
    player = scope["player_id"]
    try:
        kinds = [row["event_type"] for row in events]
        payloads = [row["payload"] for row in events]
        if operation == "MOVE":
            route = witness["route"]
            if (kinds != ["MOVE"] or payloads[0].get("player_id") != player
                    or payloads[0].get("from") != route["from"] or payloads[0].get("to") != route["to"]
                    or payloads[0].get("direction") != route["direction"]
                    or payloads[0].get("cost_paid") != {"energy": route["energy"]}
                    or observation.get("location", {}).get("room_id") != route["to"]
                    or observation.get("budgets", {}).get("energy") != before.get("budgets", {}).get("energy") - route["energy"]
                    or _lots(before.get("material_lots", [])) != _lots(observation.get("material_lots", []))):
                return None, None
            return sequence, memory
        if operation == "HARVEST":
            args = packet["arguments"]
            if (kinds != ["BUDGET_CONSUMED", "RESOURCE_TRANSFER", "ENTITY_UPDATE"]
                    or payloads[0] != {"player_id": player, "reason": "HARVEST", "cost_paid": {"energy": 2, "compute": 1}}
                    or payloads[1] != {"kind": "harvest", "from_id": args["entity_id"], "to_id": player,
                                       "resource": "materials", "amount": args["amount"], "grade": "SOUND"}
                    or payloads[2] != {"entity_id": args["entity_id"], "field": "stock_amount",
                                       "to": witness["stock"] - args["amount"], "operation": "HARVEST"}
                    or not _harvest_delta(before, observation, args["amount"])
                    or observation.get("budgets", {}).get("energy") != before.get("budgets", {}).get("energy", -1) - 2
                    or observation.get("budgets", {}).get("compute") != before.get("budgets", {}).get("compute", -1) - 1
                    or observation.get("budgets", {}).get("storage") != before.get("budgets", {}).get("storage", -1) - args["amount"]):
                return None, None
            return sequence, memory
        if operation == "CRAFT":
            args = packet["arguments"]
            created = payloads[1] if len(payloads) == 2 else {}
            item_id = created.get("entity_id")
            props, state = created.get("properties", {}), created.get("state", {})
            own_inventory = observation.get("inventory", [])
            corroborated = isinstance(own_inventory, list) and any(
                isinstance(item, dict) and item.get("item_id") == item_id and item.get("archetype_id") == args["recipe_id"]
                for item in own_inventory)
            if (kinds != ["BUDGET_CONSUMED", "ENTITY_CREATE"]
                    or payloads[0] != {"player_id": player, "reason": "CRAFT", "cost_paid": {"energy": 4, "compute": 2}}
                    or observation.get("budgets", {}).get("energy") != before.get("budgets", {}).get("energy", -1) - 4
                    or observation.get("budgets", {}).get("compute") != before.get("budgets", {}).get("compute", -1) - 2
                    or props.get("creator_id") != player
                    or props.get("archetype") != args["recipe_id"] or props.get("origin_room_id") != before.get("location", {}).get("room_id")
                    or created.get("owner_id") != player or created.get("location") != {"kind": "CONTAINER", "container_entity_id": player}
                    or state.get("equipped_slot") not in ("RIG_SLOT", None) or not _identifier(item_id)
                    or not corroborated or _lots(observation.get("material_lots", [])) == _lots(before.get("material_lots", []))):
                return None, None
            updated = reconcile(memory, packet, receipt, scope)
            return (sequence, updated) if isinstance(updated, dict) else (None, None)
        if operation == "UNEQUIP":
            item_id = packet["arguments"]["item_id"]
            old = [item for item in before.get("inventory", []) if isinstance(item, dict) and item.get("item_id") == item_id]
            new = [item for item in observation.get("inventory", []) if isinstance(item, dict) and item.get("item_id") == item_id]
            if (kinds != ["ENTITY_UPDATE"] or payloads[0] != {"entity_id": item_id, "set": {"equipped_slot": None}, "unset": []}
                    or len(old) != 1 or old[0].get("equipped_slot") != "RIG_SLOT"
                    or old[0].get("archetype_id") != "cargo_rig"
                    or len(new) != 1 or "equipped_slot" in new[0]
                    or not _counter(before.get("budgets", {}).get("storage"))
                    or not _counter(observation.get("budgets", {}).get("storage"))):
                return None, None
            loss = old[0].get("bulk") - old[0].get("equipped_bulk") + (6 if old[0].get("archetype_id") == "cargo_rig" else 0)
            if type(loss) is not int or loss < 0 or observation["budgets"]["storage"] != before["budgets"]["storage"] - loss:
                return None, None
            return sequence, memory
        if operation == "CONTRACT_FULFILL":
            args = packet["arguments"]
            # Match the stored observation and guard before invoking the purely semantic
            # policy reconciler, whose intent does not include transport coordinates.
            if (args["fixture_expected_head"] != witness.get("fixture_expected_head")
                    or not _head_matches(args["fixture_expected_head"], scope, before["sequence"])):
                return None, None
            policy_args = {key: value for key, value in args.items() if key != "fixture_expected_head"}
            updated = reconcile(memory, {**packet, "arguments": policy_args}, receipt, scope)
            return (sequence, updated) if isinstance(updated, dict) else (None, None)
    except (AttributeError, IndexError, KeyError, TypeError, ValueError):
        return None, None
    return None, None


def _prepare(connection, scope, request):
    scope_json = _json(scope)
    with connection:
        connection.execute("BEGIN IMMEDIATE")
        connection.execute("INSERT INTO fulfillment_outbox (singleton, scope) VALUES (1, ?) ON CONFLICT DO NOTHING", (scope_json,))
        old_scope, memory_text, wire, witness_text, floor = connection.execute(
            "SELECT scope, memory, wire, witness, settled_sequence FROM fulfillment_outbox WHERE singleton = 1"
        ).fetchone()
        if old_scope != scope_json:
            raise TickError("outbox_scope_mismatch")
        if wire is not None:
            return wire, witness_text, json.loads(memory_text) if memory_text else None, None
        observation, head = _observe(scope, request)
        if observation is None:
            return None, None, None, "observation_unavailable"
        if floor is not None and observation["sequence"] < floor:
            return None, None, None, "observation_predates_settlement"
        prior = json.loads(memory_text) if memory_text else None
        result = decide(observation, scope, prior)
        if not isinstance(result, dict) or set(result) != {"reason", "memory", "intent"}:
            raise TickError("invalid_policy_result")
        intent = result["intent"]
        wire = witness_text = None
        if intent is not None:
            operation = _operation(intent, scope, planned=True)
            witness = _witness(operation, intent, observation, result["memory"])
            if operation == "CONTRACT_FULFILL":
                intent = {**intent, "arguments": {**intent["arguments"], "fixture_expected_head": head}}
                witness["fixture_expected_head"] = head
            wire = _json(intent)
            witness_text = _json(witness)
        memory = result["memory"]
        connection.execute("UPDATE fulfillment_outbox SET memory = ?, wire = ?, witness = ? WHERE singleton = 1",
                           (_json(memory) if memory is not None else None, wire, witness_text))
        return wire, witness_text, memory, result["reason"]


def tick(db_path, scope, request, *, interrupt=False):
    if not _scope_valid(scope):
        raise TickError("invalid_fixture_scope")
    with closing(_database(db_path)) as connection:
        wire, witness_text, memory, reason = _prepare(connection, scope, request)
        if wire is None:
            return {"status": "waiting", "reason": reason}
        packet = json.loads(wire)
        operation = _operation(packet, scope)
        identity = {"operation": operation, "idempotency_key": packet["idempotency_key"]}
        witness = json.loads(witness_text)
        if operation == "CONTRACT_FULFILL" and (
            witness.get("fixture_expected_head") != packet["arguments"]["fixture_expected_head"]
            or not _head_matches(witness["fixture_expected_head"], scope, witness["observation"]["sequence"])
        ):
            raise TickError("outbox_head_mismatch")
        receipt = request(wire)
        if (operation == "CONTRACT_FULFILL" and isinstance(receipt, dict)
                and receipt.get("request_id") == packet["request_id"] and receipt.get("ok") is False
                and isinstance(receipt.get("error"), dict) and receipt["error"].get("code") == HEAD_REFUSED
                and not receipt.get("events") and not receipt.get("settled")):
            # The authenticated Worker returns this only after a scoped receipt miss.
            # Ambiguous replies keep the original wire for exact replay.
            with connection:
                cleared = connection.execute(
                    "UPDATE fulfillment_outbox SET wire = NULL, witness = NULL "
                    "WHERE singleton = 1 AND wire = ? AND witness = ?", (wire, witness_text))
                if cleared.rowcount != 1:
                    return {"status": "unresolved", **identity}
            return {"status": "stale_head", **identity}
        sequence, updated_memory = _confirmed(receipt, packet, operation, witness, scope, memory)
        if sequence is None:
            if interrupt and operation == "CONTRACT_FULFILL":
                os._exit(82)
            return {"status": "unresolved", **identity}
        if interrupt and operation == "CONTRACT_FULFILL":
            os._exit(82)
        with connection:
            settled = connection.execute("UPDATE fulfillment_outbox SET memory = ?, wire = NULL, witness = NULL, settled_sequence = ? "
                                         "WHERE singleton = 1 AND wire = ? AND witness = ?",
                                         (_json(updated_memory) if updated_memory is not None else None, sequence, wire, witness_text))
            if settled.rowcount != 1:
                return {"status": "unresolved", **identity}
        return {"status": "settled", **identity, "sequence": sequence}


def main():
    try:
        raw = sys.stdin.buffer.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise TickError("fixture_input_too_large")
        packet = json.loads(raw)
        if not isinstance(packet, dict):
            raise TickError("invalid_fixture_input")
        request = make_request(packet["url"], packet["access_token"], packet["seal"])
        scoped = lambda wire: request(wire)
        result = tick(Path(packet["db"]), packet["expected_scope"], scoped, interrupt=packet.get("interrupt") is True)
    except TickError as error:
        print(_json({"status": "error", "reason": str(error)}))
        return 2
    except (KeyError, OSError, ValueError, TypeError, RecursionError, sqlite3.Error):
        print(_json({"status": "error", "reason": "fixture_tick_failed"}))
        return 2
    print(_json(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
