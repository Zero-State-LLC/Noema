"""Run the durable purchase lifecycle against the local authenticated Worker."""
import json
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener
from uuid import uuid4

from purchase_outbox import SCOPE_FIELDS, TEMPO_RECEIPT_ROUTE, dispatch

COMMAND_ROUTE = "/v1/command"
OBSERVATION_SCHEMA = "noema.hosted-observation/1"


class FixtureFailure(ValueError):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def client(packet):
    base = urlsplit(packet["url"])
    if base.scheme != "http" or base.hostname != "127.0.0.1" or not base.port or base.username or base.password:
        raise FixtureFailure("Expected isolated loopback Workerd")
    if base.path not in ("", "/") or base.query or base.fragment:
        raise FixtureFailure("Unexpected fixture origin")
    opener = build_opener(ProxyHandler({}), NoRedirect())

    def post(route, payload):
        if route not in (COMMAND_ROUTE, TEMPO_RECEIPT_ROUTE):
            raise FixtureFailure("Unexpected fixture route")
        request = Request(f"http://127.0.0.1:{base.port}{route}", json.dumps(payload).encode(), headers={
            "Content-Type": "application/json", "Authorization": "Bearer " + packet["access_token"],
            "x-noema-seal": packet["seal"],
        }, method="POST")
        with opener.open(request, timeout=8) as response:
            if response.status != 200 or response.headers.get_content_type() != "application/json":
                raise FixtureFailure("Unexpected fixture HTTP result")
            private = (
                route == TEMPO_RECEIPT_ROUTE
                or "fixture_quote_request" in payload.get("arguments", {})
            )
            if private and response.headers.get("Cache-Control") != "private, no-store":
                raise FixtureFailure("Quote and receipt responses must be private and uncacheable")
            raw = response.read(1_048_577)
            if len(raw) > 1_048_576:
                raise FixtureFailure("Fixture response exceeded the test budget")
            decoded = json.loads(raw)
            if not isinstance(decoded, dict):
                raise FixtureFailure("Expected a fixture response object")
            return decoded

    return post


def fixture_scope(packet):
    expected = packet["expected_scope"]
    if (not isinstance(expected, dict) or set(expected) != set(SCOPE_FIELDS)
            or not all(isinstance(v, str) and 0 < len(v) <= 128 for v in expected.values())
            or expected["genesis_id"] != "fixture.genesis.a"
            or not re.fullmatch(r"test\.hosted-canonical\.fixture-genesis-[a-z0-9-]+", expected["world_id"])):
        raise FixtureFailure("Unexpected hosted acquisition scope")
    return expected


def bind_observation(result, expected):
    observed = result.get("observation")
    if (result.get("ok") is not True or not isinstance(observed, dict)
            or observed.get("profile") != "hosted"
            or any(observed.get(key) != value for key, value in expected.items())
            or type(observed.get("sequence")) is not int):
        raise FixtureFailure("Authenticated fixture observation did not match scope")
    return {**result, "planner_scope": expected}


def prepare_quote(operation, authority, post, db, expected):
    quote = dispatch(operation, authority, db)
    if not isinstance(quote, dict):
        raise FixtureFailure("Outbox did not prepare a purchase quote")
    request = quote.get("arguments", {}).get("fixture_quote_request")
    if (quote.get("command") != "OBSERVE" or quote.get("world_id") != expected["world_id"]
            or not isinstance(request, dict)):
        raise FixtureFailure("Outbox did not produce a read-only quote request")
    offered = bind_observation(post(COMMAND_ROUTE, quote), expected)
    if not dispatch("seal", offered, db):
        raise FixtureFailure("Outbox did not bind the authenticated quote")
    return {"purchase_key": request["purchase_key"], "listing_id": request["listing_id"]}


def purchase_lookup(db, authority, key):
    lookup = dispatch("lookup", authority, db)
    original = lookup.get("original") if isinstance(lookup, dict) else None
    if not isinstance(original, dict) or original.get("idempotency_key") != key:
        raise FixtureFailure("Outbox did not return this purchase's receipt lookup")
    return lookup


def lookup_receipt(post, db, authority, key):
    lookup = purchase_lookup(db, authority, key)
    response = post(TEMPO_RECEIPT_ROUTE, lookup)
    return dispatch("reconcile", {
        "authority": authority, "expected_purchase_key": key,
        "lookup": lookup, "receipt_route": TEMPO_RECEIPT_ROUTE, "response": response,
    }, db)


def main(operation):
    packet = json.loads(sys.stdin.readline())
    db = Path(packet["db"])
    expected = fixture_scope(packet)
    post = client(packet)
    observation = post(COMMAND_ROUTE, {
        "command": "OBSERVE", "request_id": "python.observe." + uuid4().hex, "world_id": expected["world_id"],
        "protocol_version": "1", "arguments": {"observation_schema": OBSERVATION_SCHEMA},
    })
    authority = bind_observation(observation, expected)
    if operation == "prepare":
        return prepare_quote("begin", authority, post, db, expected)
    key = packet["purchase_key"]
    if not isinstance(key, str) or not re.fullmatch(r"supply\.fill\.[a-f0-9]{32}", key):
        raise FixtureFailure("Invalid generated purchase key")
    authority["expected_purchase_key"] = key
    if operation == "replan":
        return prepare_quote("replan-refused", authority, post, db, expected)
    if operation == "foreign":
        foreign_token = packet["foreign_access_token"]
        if not isinstance(foreign_token, str) or not foreign_token or foreign_token == packet["access_token"]:
            raise FixtureFailure("Expected a distinct fixture Controller token")
        foreign = client({**packet, "access_token": foreign_token})
        response = foreign(TEMPO_RECEIPT_ROUTE, purchase_lookup(db, authority, key))
        if response != {"status": "unresolved"}:
            raise FixtureFailure("Foreign Controller did not receive an unresolved receipt reply")
        return response
    if operation == "submit":
        wire = dispatch("claim", authority, db)
        arguments = wire.get("arguments") if isinstance(wire, dict) else None
        if (not isinstance(arguments, dict) or wire.get("command") != "TRADE"
                or wire.get("world_id") != expected["world_id"]
                or wire.get("idempotency_key") != key or wire.get("request_id") != key
                or arguments.get("phase") != "fulfill" or not arguments.get("fixture_purchase_guard")):
            raise FixtureFailure("Outbox did not release this generated purchase")
        result = post(COMMAND_ROUTE, wire)
        if result.get("request_id") != key or result.get("ok") is not True or result.get("settled") is not False:
            raise FixtureFailure("Worker did not admit the purchase to the tempo queue")
        pending = lookup_receipt(post, db, authority, key)
        if pending != {"state": "unresolved", "witness": None}:
            raise FixtureFailure("Queued purchase resolved before the test-controlled clock")
        return pending
    if operation in {"recover", "prove"}:
        terminal = lookup_receipt(post, db, authority, key)
        if terminal.get("state") != ("refused" if operation == "recover" else "settled"):
            raise FixtureFailure("Worker did not return the expected terminal disposition")
        return terminal
    if operation in {"craft", "check-craft-closed"}:
        proposal = dispatch("continue", authority, db)
        if operation == "check-craft-closed":
            return {"ready": proposal is not None}
        if proposal != {"command": "COMMIT", "arguments": {"operation": "CRAFT", "recipe_id": "power_cell"}}:
            raise FixtureFailure("Outbox did not propose the acquired ingredient recipe")
        craft_key = key.replace("supply.fill.", "supply.craft.", 1)
        result = post(COMMAND_ROUTE, {**proposal, "world_id": expected["world_id"],
                                     "protocol_version": "1", "request_id": craft_key,
                                     "idempotency_key": craft_key})
        if result.get("request_id") != craft_key or result.get("ok") is not True or result.get("settled") is not False:
            raise FixtureFailure("Worker did not admit the recipe to the tempo queue")
        return {"craft_key": craft_key}
    if operation == "cold":
        status = dispatch("status", authority, db)
        if status is None or status.get("state") != "refused":
            raise FixtureFailure("Terminal refusal did not survive reopen")
        for verb in ("claim", "lookup", "continue"):
            if dispatch(verb, authority, db) is not None:
                raise FixtureFailure("Refusal unexpectedly released more work")
        return status
    raise FixtureFailure("Unknown fixture operation")


if __name__ == "__main__":
    try:
        print(json.dumps(main(sys.argv[1]), sort_keys=True))
    except FixtureFailure as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
    except Exception as error:
        print(type(error).__name__, file=sys.stderr)
        sys.exit(1)
