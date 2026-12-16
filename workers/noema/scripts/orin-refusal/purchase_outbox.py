"""One isolated power-cell acquisition. The file contains scope and wire, never credentials."""
from contextlib import closing
import json
import os
import re
import sqlite3
import sys
from pathlib import Path
from uuid import uuid4

SCOPE_FIELDS = ("player_id", "world_id", "genesis_id", "controller_id")
QUOTE_TOKEN = re.compile(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+")
TEMPO_RECEIPT_ROUTE = "/v1/fixture/tempo-receipt"
REFUSAL_REASONS = {
    "FIXTURE_PURCHASE_RESOLVE_REFUSED", "FIXTURE_PURCHASE_TERMS_REFUSED",
    "NOT_FOUND", "FORBIDDEN", "BUDGET_EXCEEDED",
}
SQLITE_INT_MAX = 2**53 - 1


def rows(value):
    return value if isinstance(value, list) and all(isinstance(row, dict) for row in value) else []


def refusal_witness(record, route, response):
    if route != TEMPO_RECEIPT_ROUTE or not isinstance(response, dict) or response.get("status") != "refused":
        return None
    revision, sequence, reason = (response.get(name) for name in ("revision", "sequence", "reason"))
    if (type(reason) is not str or reason not in REFUSAL_REASONS
            or type(revision) is not int or not 1 <= revision <= SQLITE_INT_MAX
            or type(sequence) is not int or not record["sequence"] < sequence <= SQLITE_INT_MAX):
        return None
    return {"state": "refused", "reason": reason, "revision": revision, "sequence": sequence}


def successful_witness(record, route, response):
    if not isinstance(response, dict) or response.get("status") != "found":
        return None
    outcome = response.get("outcome")
    recovered = receipt_witness(record, outcome) if isinstance(outcome, dict) else None
    sequence = response.get("sequence")
    if recovered is None or type(sequence) is not int:
        return None
    if route == TEMPO_RECEIPT_ROUTE:
        # A tempo receipt identifies the enclosing batch head.
        return recovered if recovered["sequence"] <= sequence <= SQLITE_INT_MAX else None
    return recovered if sequence == recovered["sequence"] else None


def scope(observation):
    return {key: observation[key] for key in SCOPE_FIELDS}


def owned_amount(observation, asset):
    from acquire import GRADES

    return sum(lot["amount"] for lot in rows(observation.get("material_lots"))
               if lot.get("material") == asset["material"]
               and GRADES.get(lot.get("grade"), -1) >= GRADES[asset["grade"]]
               and type(lot.get("amount")) is int and lot["amount"] > 0)


def begin(body):
    from acquire import decide_with_reserves

    observation = body["observation"]
    grounded = decide_with_reserves(body)
    if not grounded or grounded[1] is None:
        raise ValueError("No qualified purchase")
    proposal, reserves = grounded
    listing_id = proposal["arguments"]["listing_id"]
    listing, = [row for row in observation["shop_listings"] if row.get("listing_id") == listing_id]
    nonce = uuid4().hex
    key = "supply.fill." + nonce
    quote_key = "supply.quote." + nonce
    scope_id = observation["world_id"]
    envelope = {
        **proposal, "arguments": dict(proposal["arguments"]), "world_id": scope_id,
        "protocol_version": "1", "request_id": key, "idempotency_key": key,
    }
    if body.get("planner_scope") is None:
        envelope["client_action_sequence"] = 1
    quote_request = {
        "command": "OBSERVE", "world_id": scope_id, "protocol_version": "1",
        "request_id": quote_key, "idempotency_key": quote_key,
        "arguments": {
            "observation_schema": "noema.hosted-observation/1",
            "fixture_quote_request": {"listing_id": listing_id, "purchase_key": key, **reserves},
        },
    }
    return {
        "scope": scope(observation), "envelope": envelope, "listing": listing,
        "sequence": observation["sequence"], "quote_request": quote_request,
        "proposal": proposal, "owned": owned_amount(observation, listing["offer_asset"]),
    }


def purchase_still_grounded(record, packet):
    from acquire import decide_with_reserves

    observation = packet.get("observation") or {}
    if (packet.get("ok") is not True or not binding_matches(record, observation)
            or observation.get("sequence") != record["sequence"]):
        return False
    selection = decide_with_reserves(packet)
    if not selection or selection[0] != record["proposal"]:
        return False
    reserved = record["quote_request"]["arguments"]["fixture_quote_request"]
    if selection[1] != {name: reserved[name] for name in ("energy_floor", "compute_floor")}:
        return False
    listings = [row for row in rows(observation.get("shop_listings"))
                if row.get("listing_id") == record["listing"]["listing_id"]]
    return listings == [record["listing"]]


def quote_token(record, packet):
    token = packet.get("fixture_purchase_quote")
    provenance = packet.get("provenance")
    if (not isinstance(provenance, dict) or packet.get("request_id") != record["quote_request"]["request_id"]
            or provenance.get("player_id") != record["scope"]["player_id"]
            or provenance.get("controller_id") != record["scope"]["controller_id"]
            or not isinstance(token, str) or len(token) > 2048 or not QUOTE_TOKEN.fullmatch(token)
            or not purchase_still_grounded(record, packet)):
        return None
    return token


def binding_matches(record, observation):
    return (isinstance(observation, dict) and observation.get("profile") == "hosted"
            and all(observation.get(k) == v for k, v in record["scope"].items()))


def receipt_witness(record, receipt):
    if (receipt.get("ok") is not True or receipt.get("settled") is not True
            or receipt.get("request_id") != record["envelope"]["request_id"]):
        return None
    buyer = record["scope"]["player_id"]
    provenance = receipt.get("provenance") or {}
    if (provenance.get("player_id") != buyer
            or provenance.get("controller_id") != record["scope"]["controller_id"]):
        return None
    receipt_observation = receipt.get("observation")
    if not isinstance(receipt_observation, dict) or any(
        key in receipt_observation and receipt_observation[key] != value
        for key, value in record["scope"].items()
    ):
        return None
    listing = record["listing"]
    prefix = "fill." + listing["listing_id"] + "."
    fixture_world = re.fullmatch(
        r"test\.hosted-canonical\.(transport-boundary|fixture-genesis-[0-9a-f]{10})",
        record["scope"]["world_id"],
    )
    if not fixture_world:
        return None
    event_prefix = "evt.tw." + fixture_world[1] + "."
    events = [row for row in rows(receipt.get("events"))
              if type(row.get("sequence")) is int and row["sequence"] > record["sequence"]
              and isinstance(row.get("payload"), dict)
              and row.get("event_id") == f"{event_prefix}{row['sequence']:06d}"]
    accepted = [
        event for event in events
        if event.get("event_type") == "TRADE_ACCEPTED"
        and event["payload"].get("accepted_by") == buyer
        and isinstance(event["payload"].get("trade_id"), str)
        and event["payload"]["trade_id"].startswith(prefix)
        and event["payload"]["trade_id"][len(prefix):].isdigit()
    ]
    if len(accepted) != 1:
        return None
    trade = accepted[0]["payload"]["trade_id"]
    stall = listing["stall_id"]
    legs = [event["payload"] for event in events
            if event.get("event_type") == "RESOURCE_TRANSFER"
            and event["payload"].get("trade_id") == trade and event["sequence"] < accepted[0]["sequence"]]
    expected = [
        (buyer, stall, "energy", listing["ask_asset"]["amount"]),
        (stall, buyer, "storage", listing["offer_asset"]["amount"]),
    ]
    actual = [(e.get("from_id"), e.get("to_id"), e.get("resource"), e.get("amount")) for e in legs]
    if (len(actual) != len(expected) or any(type(leg[3]) is not int for leg in actual)
            or any(leg not in actual for leg in expected)):
        return None
    return {"trade_id": trade, "sequence": accepted[0]["sequence"]}


def ensure_schema(conn):
    conn.execute("""CREATE TABLE IF NOT EXISTS purchase (
        slot INTEGER PRIMARY KEY CHECK (slot = 1),
        request TEXT NOT NULL,
        released INTEGER NOT NULL DEFAULT 0 CHECK (released IN (0, 1)),
        witness TEXT,
        refusal TEXT
    )""")
    columns = {column[1] for column in conn.execute("PRAGMA table_info(purchase)")}
    if "refusal" not in columns:
        conn.execute("ALTER TABLE purchase ADD COLUMN refusal TEXT")
    conn.execute("""CREATE TABLE IF NOT EXISTS refused_purchase (
        purchase_key TEXT PRIMARY KEY,
        scope TEXT NOT NULL,
        refusal TEXT NOT NULL
    )""")


def dispatch(operation, packet, db):
    try:
        fd = os.open(db, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError:
        if Path(db).stat().st_mode & 0o077:
            raise PermissionError("Purchase outbox must be private")
    else:
        os.close(fd)
    with closing(sqlite3.connect(db, timeout=5, isolation_level=None)) as conn:
        conn.execute("PRAGMA synchronous=FULL")
        conn.execute("BEGIN IMMEDIATE")
        ensure_schema(conn)
        row = conn.execute("SELECT request, released, witness, refusal FROM purchase WHERE slot = 1").fetchone()
        if operation == "status" and packet.get("expected_purchase_key"):
            closed = conn.execute(
                "SELECT scope, refusal FROM refused_purchase WHERE purchase_key = ?",
                (packet["expected_purchase_key"],),
            ).fetchone()
            if closed:
                observation = packet.get("observation")
                bound = packet.get("ok") is True and binding_matches({"scope": json.loads(closed[0])}, observation)
                conn.execute("COMMIT")
                return json.loads(closed[1]) if bound else None
        if row is None:
            if operation == "begin":
                record = begin(packet)
                conn.execute("INSERT INTO purchase (slot, request) VALUES (1, ?)", (json.dumps(record, sort_keys=True),))
                result = record["quote_request"]
            elif operation == "status":
                result = {"state": "idle"}
            elif operation in {"seal", "retire-unreleased"}:
                result = False
            elif operation == "reconcile":
                result = {"state": "unresolved", "witness": None}
            else:
                result = None
        else:
            record = json.loads(row[0])
            released = bool(row[1])
            witness = json.loads(row[2]) if row[2] else None
            refusal = json.loads(row[3]) if row[3] else None
            observation = packet.get("observation") or {}
            bound = packet.get("ok") is True and binding_matches(record, observation)
            envelope = record["envelope"]
            sealed = "fixture_purchase_guard" in envelope["arguments"]
            expected = packet.get("expected_purchase_key") == envelope["idempotency_key"]
            if operation == "status":
                state = ("settled" if witness else "unresolved") if released else ("quoted" if sealed else "awaiting_quote")
                result = None
                if bound and (not packet.get("expected_purchase_key") or expected):
                    result = {**(refusal or {"state": state}), "purchase_key": envelope["idempotency_key"]}
            elif operation == "begin":
                result = record["quote_request"] if not released and not sealed and purchase_still_grounded(record, packet) else None
            elif operation == "seal":
                result = False
                token = quote_token(record, packet) if not released else None
                if token and (not sealed or envelope["arguments"]["fixture_purchase_guard"] == token):
                    if not sealed:
                        envelope["arguments"]["fixture_purchase_guard"] = token
                        conn.execute("UPDATE purchase SET request = ? WHERE slot = 1", (json.dumps(record, sort_keys=True),))
                    result = True
            elif operation == "retire-unreleased":
                # After possible dispatch the receipt path owns this slot, even on a miss.
                result = expected and bound and not released
                if result:
                    conn.execute("DELETE FROM purchase WHERE slot = 1")
            elif operation == "replan-refused":
                result = None
                sequence = observation.get("sequence") if bound else None
                if expected and refusal and type(sequence) is int and sequence >= refusal["sequence"]:
                    from acquire import decide_with_reserves
                    selection = decide_with_reserves(packet)
                    if selection and selection[1] is not None:
                        replacement = begin(packet)
                        conn.execute(
                            "INSERT INTO refused_purchase VALUES (?, ?, ?)",
                            (envelope["idempotency_key"], json.dumps(record["scope"]), json.dumps(refusal)),
                        )
                        conn.execute("UPDATE purchase SET request = ?, released = 0, witness = NULL, refusal = NULL WHERE slot = 1",
                                     (json.dumps(replacement, sort_keys=True),))
                        result = replacement["quote_request"]
            elif operation == "claim":
                result = None
                if expected and sealed and not released and purchase_still_grounded(record, packet):
                    conn.execute("UPDATE purchase SET released = 1 WHERE slot = 1")
                    result = envelope
            elif operation == "lookup":
                result = None
                if expected and bound and released and witness is None and refusal is None:
                    result = {"original": record["envelope"], "genesis_id": record["scope"]["genesis_id"]}
            elif operation == "reconcile":
                authority = packet.get("authority")
                lookup = packet.get("lookup")
                response = packet.get("response")
                authorized = (expected and isinstance(authority, dict) and authority.get("ok") is True
                              and binding_matches(record, authority.get("observation")))
                matching = authorized and released and lookup == {"original": envelope, "genesis_id": record["scope"]["genesis_id"]}
                if matching and witness is None and refusal is None:
                    offer_refusal = refusal_witness(record, packet.get("receipt_route"), response)
                    if offer_refusal:
                        conn.execute("UPDATE purchase SET refusal = ? WHERE slot = 1", (json.dumps(offer_refusal),))
                        refusal = offer_refusal
                    else:
                        recovered = successful_witness(record, packet.get("receipt_route"), response)
                        if recovered is not None:
                            conn.execute("UPDATE purchase SET witness = ? WHERE slot = 1", (json.dumps(recovered),))
                            witness = recovered
                result = {"state": "unresolved", "witness": None}
                if authorized and refusal:
                    result = refusal
                elif authorized and witness:
                    result = {"state": "settled", "witness": witness}
            elif operation == "continue":
                if (not expected or not bound or witness is None or type(observation.get("sequence")) is not int
                        or observation["sequence"] < witness["sequence"]
                        or owned_amount(observation, record["listing"]["offer_asset"]) <
                           record["owned"] + record["listing"]["offer_asset"]["amount"]):
                    result = None
                else:
                    from acquire import decide
                    proposal = decide(packet)
                    result = proposal if proposal and proposal["command"] == "COMMIT" else None
            else:
                raise ValueError("Unknown operation")
        conn.execute("COMMIT")
    return result


if __name__ == "__main__":
    operation, packet_path, db_path = sys.argv[1:]
    packet = json.loads(sys.stdin.readline()) if packet_path == "-" else json.loads(Path(packet_path).read_text())
    if operation == "begin-crash":
        dispatch("begin", packet, db_path)
        os._exit(71)
    if operation == "seal-crash":
        if not dispatch("seal", packet, db_path):
            raise ValueError("Quote was not sealed")
        os._exit(72)
    print(json.dumps(dispatch(operation, packet, db_path), sort_keys=True))
