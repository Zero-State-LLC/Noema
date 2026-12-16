"""Run one scoped annex initiative tick against the isolated Worker."""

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

from planner import COLLABORATOR_OPS, COMMISSION, LIFECYCLE, OWNER_OPS, PROJECT, _scope_valid, decide


OBSERVE = "/v1/fixture/annex-initiative"
RENEWAL_RECEIPT = "/v1/fixture/annex-lifecycle-receipt"
MAX_BYTES = 64 * 1024
PACKET_FIELDS = frozenset({
    "world_id", "genesis_id", "expected_revision", "expected_sequence", "project_id", "project_revision",
    "topology_revision", "idempotency_key",
})
LIFECYCLE_OPS = (OWNER_OPS | COLLABORATOR_OPS) - {"PROJECT_COMMISSION"}


class TickError(ValueError):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _json(value):
    return json.dumps(value, separators=(",", ":"), sort_keys=True, allow_nan=False)


def _header_secret(value):
    return isinstance(value, str) and re.fullmatch(r"[!-~]{1,8192}", value) is not None


def make_request(url, token, seal):
    try:
        origin = urlsplit(url)
        port = origin.port
    except (AttributeError, TypeError, ValueError) as error:
        raise TickError("invalid_loopback_origin") from error
    if (origin.scheme != "http" or origin.hostname != "127.0.0.1" or not port
            or origin.netloc != f"127.0.0.1:{port}" or origin.path not in ("", "/")
            or origin.query or origin.fragment):
        raise TickError("invalid_loopback_origin")
    if not _header_secret(token) or not _header_secret(seal):
        raise TickError("invalid_fixture_credentials")
    opener = build_opener(ProxyHandler({}), NoRedirect())
    headers = {
        "Authorization": "Bearer " + token, "X-Noema-Seal": seal,
        "Accept": "application/json", "Cache-Control": "no-store",
    }

    def request(route, wire=None):
        if route == OBSERVE and wire is None:
            req = Request(f"http://127.0.0.1:{port}{route}", headers=headers, method="GET")
        elif route in (LIFECYCLE, COMMISSION, RENEWAL_RECEIPT) and isinstance(wire, str):
            req = Request(f"http://127.0.0.1:{port}{route}", data=wire.encode(),
                          headers={**headers, "Content-Type": "application/json"}, method="POST")
        else:
            raise TickError("invalid_fixture_route")
        try:
            with opener.open(req, timeout=8) as response:
                if (response.status != 200 or response.headers.get_content_type() != "application/json"
                        or response.headers.get("Cache-Control") != "private, no-store"):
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


def _private_database(path):
    fd = os.open(path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
            raise TickError("unprivate_outbox")
    finally:
        os.close(fd)
    connection = sqlite3.connect(path, timeout=12)
    try:
        connection.execute("PRAGMA synchronous = FULL")
        connection.execute("""
            CREATE TABLE IF NOT EXISTS initiative_outbox (
                singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
                scope TEXT NOT NULL,
                memory TEXT,
                pending_route TEXT,
                pending_wire TEXT,
                settled_revision INTEGER,
                settled_sequence INTEGER,
                CHECK ((pending_route IS NULL) = (pending_wire IS NULL)),
                CHECK ((settled_revision IS NULL) = (settled_sequence IS NULL))
            )
        """)
    except Exception:
        connection.close()
        raise
    return connection


def _packet(route, wire, scope):
    packet = json.loads(wire)
    operation = packet.get("operation") if isinstance(packet, dict) else None
    if route == COMMISSION:
        expected = PACKET_FIELDS
        operation = "PROJECT_COMMISSION"
    elif route == LIFECYCLE and isinstance(operation, str) and operation in LIFECYCLE_OPS:
        expected = PACKET_FIELDS | {"operation"}
    else:
        raise TickError("invalid_outbox_intent")
    if (not isinstance(packet, dict) or set(packet) != expected
            or packet.get("world_id") != scope["world_id"] or packet.get("genesis_id") != scope["genesis_id"]
            or packet.get("project_id") != PROJECT
            or not all(type(packet[field]) is int and 0 <= packet[field] <= 2**53 - 1 for field in (
                "expected_revision", "expected_sequence", "topology_revision", "project_revision",
            ))
            or (packet["project_revision"] == 0) != (operation == "PROJECT_PROPOSE")
            or not isinstance(packet.get("idempotency_key"), str)
            or not re.fullmatch(r"orin\.annex\.[a-f0-9]{40}", packet["idempotency_key"])):
        raise TickError("invalid_outbox_intent")
    return packet, operation


def _prepare(connection, scope, request):
    scope_json = _json(scope)
    with connection:
        connection.execute("BEGIN IMMEDIATE")
        connection.execute("INSERT INTO initiative_outbox (singleton, scope) VALUES (1, ?) ON CONFLICT DO NOTHING",
                           (scope_json,))
        retained_scope, memory, route, wire, revision, sequence = connection.execute("""
            SELECT scope, memory, pending_route, pending_wire, settled_revision, settled_sequence
            FROM initiative_outbox WHERE singleton = 1
        """).fetchone()
        if retained_scope != scope_json:
            raise TickError("outbox_scope_mismatch")
        if route is not None:
            return route, wire, None, True
        observation = request(OBSERVE)
        if observation is None:
            return None, None, "observation_unavailable", False
        if revision is not None and all(observation.get(field) == value for field, value in scope.items()):
            observed_revision, observed_sequence = observation.get("revision"), observation.get("sequence")
            if (type(observed_revision) is int and type(observed_sequence) is int
                    and (observed_revision < revision or observed_sequence < sequence)):
                return None, None, "observation_predates_settlement", False
        result = decide(observation, scope, json.loads(memory) if memory is not None else None)
        intent = result["intent"]
        if intent is not None:
            route, wire = intent["route"], _json(intent["packet"])
            _packet(route, wire, scope)
        next_memory = result["memory"]
        connection.execute(
            "UPDATE initiative_outbox SET memory = ?, pending_route = ?, pending_wire = ? WHERE singleton = 1",
            (_json(next_memory) if next_memory is not None else None, route, wire),
        )
        return route, wire, result["reason"], False


def _confirmed(receipt, packet, operation):
    if (not isinstance(receipt, dict) or receipt.get("ok") is not True or type(receipt.get("idempotent")) is not bool
            or type(receipt.get("revision")) is not int or receipt["revision"] != packet["expected_revision"] + 1
            or type(receipt.get("sequence")) is not int or receipt["sequence"] != packet["expected_sequence"] + 1):
        return False
    outcome = receipt.get("outcome")
    if (not isinstance(outcome, dict) or outcome.get("ok") is not True
            or not isinstance(outcome.get("event_id"), str) or not outcome["event_id"].strip()):
        return False
    if operation == "PROJECT_COMMISSION":
        return outcome.get("commission_id") == "commission.test.1"
    return (outcome.get("operation") == operation and outcome.get("project_id") == packet["project_id"]
            and type(outcome.get("project_revision")) is int
            and outcome["project_revision"] == packet["project_revision"] + 1)


def _confirmed_renewal_no_effect(receipt, packet, scope):
    if (not isinstance(receipt, dict) or receipt.get("schema") != "annex-lifecycle-resolution/1"
            or receipt.get("ok") is not False or receipt.get("status") != "NOT_APPLIED"
            or receipt.get("reason") != "STALE_WRITER_HEAD" or packet.get("operation") != "TASK_RENEW"):
        return False
    if any(receipt.get(field) != value for field, value in scope.items()):
        return False
    if any(type(receipt.get(field)) is not type(value) or receipt[field] != value for field, value in packet.items()):
        return False
    maximum = 2**53 - 1
    revision, sequence = receipt.get("revision"), receipt.get("sequence")
    return (type(revision) is int and packet["expected_revision"] < revision <= maximum
            and type(sequence) is int and packet["expected_sequence"] <= sequence <= maximum)


def tick(db_path, scope, request, *, interrupt=False):
    if not _scope_valid(scope):
        raise TickError("invalid_fixture_scope")
    with closing(_private_database(db_path)) as connection:
        route, wire, waiting_reason, pending = _prepare(connection, scope, request)
        if route is None:
            return {"status": "waiting", "reason": waiting_reason}
        packet, operation = _packet(route, wire, scope)
        receipt_route = RENEWAL_RECEIPT if pending and operation == "TASK_RENEW" else route
        receipt = request(receipt_route, wire)
        identity = {"operation": operation, "idempotency_key": packet["idempotency_key"]}
        applied = _confirmed(receipt, packet, operation)
        no_effect = _confirmed_renewal_no_effect(receipt, packet, scope)
        if not applied and not no_effect:
            if interrupt:
                os._exit(82)
            return {"status": "unresolved", **identity}
        with connection:
            connection.execute(
                "UPDATE initiative_outbox SET pending_route = NULL, pending_wire = NULL, "
                "settled_revision = ?, settled_sequence = ? "
                "WHERE singleton = 1 AND pending_route = ? AND pending_wire = ?",
                (receipt["revision"], receipt["sequence"], route, wire),
            )
        if no_effect:
            return {"status": "superseded", **identity, "reason": "stale_writer_head",
                    "revision": receipt["revision"], "sequence": receipt["sequence"]}
        return {
            "status": "settled", **identity, "revision": receipt["revision"],
            "sequence": receipt["sequence"], "idempotent": receipt["idempotent"],
        }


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
