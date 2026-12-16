"""Qualification adapter. Talks only to the local authenticated Workerd fixture."""
from contextlib import closing
import json
import os
from pathlib import Path
import sqlite3
import sys
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from purchase_outbox import TEMPO_RECEIPT_ROUTE, dispatch, ensure_schema, scope


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def client(packet):
    base = urlsplit(packet["url"])
    if base.scheme != "http" or base.hostname != "127.0.0.1" or not base.port or base.username or base.password:
        raise ValueError("Expected isolated loopback Workerd")
    if base.path not in ("", "/") or base.query or base.fragment:
        raise ValueError("Unexpected fixture origin")
    opener = build_opener(ProxyHandler({}), NoRedirect())

    def post(route, payload):
        request = Request(f"http://127.0.0.1:{base.port}{route}", json.dumps(payload).encode(), headers={
            "Content-Type": "application/json", "Authorization": "Bearer " + packet["access_token"],
            "x-noema-seal": packet["seal"],
        }, method="POST")
        with opener.open(request, timeout=8) as response:
            if response.status != 200 or response.headers.get_content_type() != "application/json":
                raise ValueError("Unexpected fixture HTTP result")
            if route == TEMPO_RECEIPT_ROUTE and response.headers.get("Cache-Control") != "private, no-store":
                raise ValueError("Receipt response must be private and uncacheable")
            raw = response.read(1_048_577)
            if len(raw) > 1_048_576:
                raise ValueError("Fixture response exceeded the test budget")
            return json.loads(raw)

    return post


def seed_pending(db, authority, original, expected_sequence):
    """Seed only the already-submitted state. The hosted fixture owns prepare and claim."""
    observed = authority["observation"]
    if (observed["sequence"] != expected_sequence or observed["world_id"] != original["world_id"]
            or observed["genesis_id"] != "fixture.genesis.a"
            or not observed["world_id"].startswith("test.hosted-canonical.fixture-genesis-")
            or original["request_id"] != original["idempotency_key"] or original["command"] != "TRADE"
            or not original["arguments"]["fixture_purchase_guard"]):
        raise ValueError("Unexpected hosted acquisition scope")
    fd = os.open(db, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    os.close(fd)
    with closing(sqlite3.connect(db, isolation_level=None)) as conn:
        conn.execute("PRAGMA synchronous=FULL")
        conn.execute("BEGIN IMMEDIATE")
        ensure_schema(conn)
        record = {"scope": scope(observed), "envelope": original, "sequence": expected_sequence}
        conn.execute("INSERT INTO purchase (slot, request, released) VALUES (1, ?, 1)", (json.dumps(record),))
        conn.execute("COMMIT")


def main(operation):
    packet = json.loads(sys.stdin.readline())
    db = Path(packet["db"])
    original = packet["original"]
    key = original["idempotency_key"]
    post = client(packet)
    observation = post("/v1/command", {
        "command": "OBSERVE", "request_id": f"python.observe.{operation}", "world_id": original["world_id"],
        "protocol_version": "1", "arguments": {"observation_schema": "noema.hosted-observation/1"},
    })
    if observation.get("ok") is not True or observation.get("observation", {}).get("profile") != "hosted":
        raise ValueError("Authenticated observation missing")
    if operation == "seed":
        seed_pending(db, observation, original, packet["sequence"])
    authority = {**observation, "expected_purchase_key": key}
    if operation in {"seed", "recover"}:
        lookup = dispatch("lookup", authority, db)
        if lookup is None or lookup["original"] != original:
            raise ValueError("Unexpected durable lookup envelope")
        response = post(TEMPO_RECEIPT_ROUTE, lookup)
        return dispatch("reconcile", {
            "authority": authority, "expected_purchase_key": key,
            "lookup": lookup, "receipt_route": TEMPO_RECEIPT_ROUTE, "response": response,
        }, db)
    if operation == "cold":
        status = dispatch("status", authority, db)
        if status is None or status.get("state") != "refused":
            raise ValueError("Terminal refusal did not survive reopen")
        for verb in ("claim", "lookup", "continue"):
            if dispatch(verb, authority, db) is not None:
                raise ValueError("Refusal unexpectedly released more work")
        return status
    raise ValueError("Unknown fixture operation")


if __name__ == "__main__":
    print(json.dumps(main(sys.argv[1]), sort_keys=True))
