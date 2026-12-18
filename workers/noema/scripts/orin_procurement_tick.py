"""One durable procurement tick for the exclusive-scheduling annex fixture."""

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

from procurement import FOUNDRY, MATERIAL, SCOPE_FIELDS, SITE, decide


OBSERVE = "/v1/fixture/annex-initiative"
COMMAND = "/v1/command"
MAX_BYTES = 256 * 1024
KEY = re.compile(r"orin\.annex\.procure\.[a-f0-9]{32}")
WORLD = re.compile(r"test\.hosted-canonical\.fixture-commission-[a-f0-9]{10}")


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
            and all(isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_.:-]{1,128}", value) for value in scope.values())
            and WORLD.fullmatch(scope["world_id"]) and scope["genesis_id"] == "fixture.genesis.annex")


def make_request(url, token, seal):
    try:
        origin = urlsplit(url)
        port = origin.port
    except (AttributeError, TypeError, ValueError) as error:
        raise TickError("invalid_loopback_origin") from error
    if (origin.scheme != "http" or origin.hostname != "127.0.0.1" or not port
            or origin.netloc != f"127.0.0.1:{port}" or origin.path not in ("", "/") or origin.query or origin.fragment):
        raise TickError("invalid_loopback_origin")
    if not all(isinstance(value, str) and re.fullmatch(r"[!-~]{1,8192}", value) for value in (token, seal)):
        raise TickError("invalid_fixture_credentials")
    opener = build_opener(ProxyHandler({}), NoRedirect())
    headers = {"Authorization": "Bearer " + token, "X-Noema-Seal": seal, "Accept": "application/json",
               "Cache-Control": "no-store"}

    def request(route, wire=None):
        if route == OBSERVE and wire is None:
            req = Request(f"http://127.0.0.1:{port}{route}", headers=headers, method="GET")
        elif route == COMMAND and isinstance(wire, str):
            req = Request(f"http://127.0.0.1:{port}{route}", data=wire.encode(), method="POST",
                          headers={**headers, "Content-Type": "application/json"})
        else:
            raise TickError("invalid_fixture_route")
        try:
            with opener.open(req, timeout=8) as response:
                if response.status != 200 or response.headers.get_content_type() != "application/json":
                    return None
                if route == OBSERVE and response.headers.get("Cache-Control") != "private, no-store":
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
            CREATE TABLE IF NOT EXISTS procurement_outbox (
                singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
                scope TEXT NOT NULL, memory TEXT, wire TEXT, witness TEXT, settled_sequence INTEGER,
                CHECK ((wire IS NULL) = (witness IS NULL))
            )
        """)
    except Exception:
        connection.close()
        raise
    return connection


def _observing(scope, request):
    annex = request(OBSERVE)
    if not isinstance(annex, dict):
        return None, None
    key = "orin.annex.observe." + uuid4().hex
    reply = request(COMMAND, _json({
        "command": "OBSERVE", "arguments": {"observation_schema": "noema.hosted-observation/1"},
        "world_id": scope["world_id"], "request_id": key, "protocol_version": "1",
    }))
    observation = reply.get("observation") if isinstance(reply, dict) and reply.get("ok") is True else None
    if not isinstance(observation, dict) or reply.get("request_id") != key:
        return None, None
    return observation, annex


def _operation(packet, scope):
    key = packet.get("idempotency_key")
    if (set(packet) != {"world_id", "request_id", "idempotency_key", "protocol_version", "command", "arguments"}
            or packet["world_id"] != scope["world_id"] or packet["protocol_version"] != "1"
            or not isinstance(key, str) or KEY.fullmatch(key) is None or packet["request_id"] != key
            or not isinstance(packet["arguments"], dict)):
        raise TickError("invalid_outbox_intent")
    command, args = packet["command"], packet["arguments"]
    if command == "MOVE" and set(args) in ({"direction"}, {"exit_id"}) and isinstance(next(iter(args.values())), str):
        return command
    if command == "COMMIT" and args == {"operation": "REFINE", "material": MATERIAL}:
        return "REFINE"
    if (command == "COMMIT" and set(args) == {"operation", "entity_id", "amount"} and args["operation"] == "HARVEST"
            and isinstance(args["entity_id"], str) and _counter(args["amount"]) and 1 <= args["amount"] <= 4):
        return "HARVEST"
    raise TickError("invalid_outbox_intent")


def _lots(rows):
    if not isinstance(rows, list) or len(rows) > 9:
        raise ValueError("invalid material witness")
    lots = {}
    for lot in rows:
        key = (lot["material"], lot["grade"], lot.get("origin_room_id", ""))
        if (not all(isinstance(value, str) for value in key) or key in lots
                or not _counter(lot["amount"]) or not 1 <= lot["amount"] <= 16):
            raise ValueError("invalid material witness")
        lots[key] = lot["amount"]
    return lots


def _witness(operation, packet, observation, annex):
    location, args = observation["location"], packet["arguments"]
    witness = {
        "sequence": observation["sequence"], "cycle": observation["cycle"], "revision": annex["revision"],
        "room": location["room_id"], "lots": observation["material_lots"],
        "budgets": {key: observation["budgets"][key] for key in ("energy", "compute", "storage")},
    }
    if operation == "MOVE":
        field, choice = next(iter(args.items()))
        route, = (row for row in location["exits"] if row.get(field) == choice)
        cost, = (row["requires"]["energy"] for row in observation["affordances"]
                 if row.get("action") == "MOVE" and row.get("verb") == "MOVE" and row.get("target_id") == route["direction"])
        witness.update(destination=route["to_room_id"], direction=route["direction"], move_energy=cost)
    elif operation == "HARVEST":
        source, = (row for row in location["entities"] if row.get("entity_id") == args["entity_id"])
        witness["stock"] = source["stock_amount"]
    else:
        witness["structures"] = [row["entity_id"] for row in location["entities"] if row.get("entity_type") == "INFRASTRUCTURE"]
    return witness


def _budget_effect(before, after, energy, compute=0, storage=0):
    for field, change in (("energy", -energy), ("compute", -compute), ("storage", storage)):
        if not _counter(after.get(field)) or after[field] != before[field] + change:
            return False
    return True


def _confirmed(receipt, packet, operation, witness, scope):
    if (not isinstance(receipt, dict) or receipt.get("ok") is not True or receipt.get("settled") is not True
            or receipt.get("request_id") != packet["request_id"]):
        return None
    try:
        provenance, observation, events = receipt["provenance"], receipt["observation"], receipt["events"]
        if (any(provenance.get(field) != scope[field] for field in ("player_id", "controller_id"))
                or observation["player_id"] != scope["player_id"]
                or any(field in observation and observation[field] != value for field, value in scope.items())
                or observation["cycle"] != witness["cycle"] or observation.get("in_world") is not True
                or not isinstance(events, list) or not 1 <= len(events) <= 3):
            return None
        sequence = witness["sequence"] + len(events)
        if (not _counter(observation.get("sequence")) or observation["sequence"] != sequence
                or any(not _counter(event.get("sequence")) or event["sequence"] != witness["sequence"] + index
                       or not isinstance(event.get("event_id"), str) or not event["event_id"]
                       for index, event in enumerate(events, 1))
                or len({event["event_id"] for event in events}) != len(events)):
            return None
        kinds = [event["event_type"] for event in events]
        payloads = [event["payload"] for event in events]
        before, after = _lots(witness["lots"]), _lots(observation["material_lots"])
        room = observation["location"]["room_id"]
        if operation == "MOVE":
            expected = {"player_id": scope["player_id"], "from": witness["room"], "to": witness["destination"],
                        "direction": witness["direction"], "cost_paid": {"energy": witness["move_energy"]}}
            if (kinds != ["MOVE"] or any(payloads[0].get(key) != value for key, value in expected.items())
                    or room != witness["destination"] or before != after
                    or not _budget_effect(witness["budgets"], observation["budgets"], witness["move_energy"])):
                return None
            return sequence

        if room != FOUNDRY or witness["room"] != room:
            return None
        budget_event = {"player_id": scope["player_id"], "reason": operation, "cost_paid": {"energy": 2, "compute": 1}}
        if payloads[0] != budget_event:
            return None
        sound = (MATERIAL, "SOUND", FOUNDRY)
        refined = (MATERIAL, "REFINED", FOUNDRY)
        if operation == "HARVEST":
            amount, source = packet["arguments"]["amount"], packet["arguments"]["entity_id"]
            if (kinds != ["BUDGET_CONSUMED", "RESOURCE_TRANSFER", "ENTITY_UPDATE"] or payloads[1] != {
                "kind": "harvest", "from_id": source, "to_id": scope["player_id"], "resource": "materials",
                "amount": amount, "grade": "SOUND",
            } or payloads[2] != {"entity_id": source, "field": "stock_amount", "to": witness["stock"] - amount,
                                  "operation": "HARVEST"}):
                return None
            before[sound] = before.get(sound, 0) + amount
            storage = -amount
        else:
            if (kinds != ["BUDGET_CONSUMED", "ENTITY_UPDATE"] or payloads[1]["entity_id"] not in witness["structures"]
                    or payloads[1].get("set") != {"last_refine_cycle": witness["cycle"], "refined_material": MATERIAL}
                    or payloads[1].get("unset") != [] or before.get(sound, 0) < 2):
                return None
            before[sound] -= 2
            if before[sound] == 0:
                del before[sound]
            before[refined] = before.get(refined, 0) + 1
            storage = 1
        if before == after and _budget_effect(witness["budgets"], observation["budgets"], 2, 1, storage):
            return sequence
    except (AttributeError, IndexError, KeyError, TypeError, ValueError):
        return None
    return None


def _prepare(connection, scope, request):
    scope_json = _json(scope)
    with connection:
        connection.execute("BEGIN IMMEDIATE")
        connection.execute("INSERT INTO procurement_outbox (singleton, scope) VALUES (1, ?) ON CONFLICT DO NOTHING", (scope_json,))
        old_scope, memory, wire, witness, floor = connection.execute("""
            SELECT scope, memory, wire, witness, settled_sequence FROM procurement_outbox WHERE singleton = 1
        """).fetchone()
        if old_scope != scope_json:
            raise TickError("outbox_scope_mismatch")
        if wire is not None:
            return wire, witness, None
        observation, annex = _observing(scope, request)
        if observation is None:
            return None, None, "observations_unavailable"
        current = observation.get("sequence")
        if floor is not None and _counter(current) and current < floor:
            return None, None, "observation_predates_settlement"
        result = decide(observation, annex, scope, json.loads(memory) if memory is not None else None)
        intent = result["intent"]
        if intent is not None:
            operation = _operation(intent, scope)
            wire, witness = _json(intent), _json(_witness(operation, intent, observation, annex))
        memory = result["memory"]
        connection.execute("UPDATE procurement_outbox SET memory = ?, wire = ?, witness = ? WHERE singleton = 1",
                           (_json(memory) if memory is not None else None, wire, witness))
        return wire, witness, result["reason"]


def tick(db_path, scope, request, *, interrupt=False):
    if not _scope_valid(scope):
        raise TickError("invalid_fixture_scope")
    with closing(_database(db_path)) as connection:
        wire, witness, reason = _prepare(connection, scope, request)
        if wire is None:
            return {"status": "waiting", "reason": reason}
        packet = json.loads(wire)
        operation = _operation(packet, scope)
        receipt = request(COMMAND, wire)
        identity = {"operation": operation, "idempotency_key": packet["idempotency_key"]}
        sequence = _confirmed(receipt, packet, operation, json.loads(witness), scope)
        if sequence is None:
            if interrupt:
                os._exit(82)
            return {"status": "unresolved", **identity}
        with connection:
            connection.execute("UPDATE procurement_outbox SET wire = NULL, witness = NULL, settled_sequence = ? "
                               "WHERE singleton = 1 AND wire = ? AND witness = ?", (sequence, wire, witness))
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
        result = tick(Path(packet["db"]), packet["expected_scope"], request, interrupt=packet.get("interrupt") is True)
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
