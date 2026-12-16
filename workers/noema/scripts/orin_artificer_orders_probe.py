"""Trusted bridge for one signed order action in the disposable Artificer trial."""
import json
import os
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from noema_client import NoemaClient
from noema_client.config import StoredCredential, save_credential
from noema_client.policy import ClientPolicy
from noema_orin.artificer_orders import (
    VerifiedOrderCraft, _can_craft, _same_anchor_head, _signed_orders, propose_artificer_order,
)
from noema_orin.scope import PersistenceScope

from orin_institution_probe import FIXTURE_ADMIN, LIMIT, fixture_transport

FIELDS = {"url", "scope", "token", "seal", "public_frame", "execute", "index"}
SYNTHETIC_ID = re.compile(r"[a-zA-Z0-9_.:-]{1,128}")


class OrderProbeFailure(ValueError):
    def __init__(self, code):
        self.code = code


def read_order_packet():
    raw = sys.stdin.buffer.read(LIMIT + 1)
    if len(raw) > LIMIT:
        raise ValueError("fixture packet exceeds byte limit")
    packet = json.loads(raw)
    if not isinstance(packet, dict) or not FIELDS <= set(packet) <= FIELDS | {"witness"}:
        raise ValueError("unexpected Artificer packet fields")
    return packet


def run(packet):
    origin = urlsplit(packet["url"])
    if (origin.scheme != "http" or origin.hostname != "127.0.0.1" or origin.port is None
            or origin.netloc != f"127.0.0.1:{origin.port}" or origin.path not in ("", "/")
            or origin.fragment or origin.query):
        raise ValueError("invalid disposable Workerd origin")
    scope = PersistenceScope(**packet["scope"])
    if (not re.fullmatch(r"test\.hosted-canonical\.receipt-[0-9a-f]{10}", scope.world_id)
            or scope.genesis_id != "fixture.genesis.artificer-d"):
        raise ValueError("invalid Artificer trial scope")

    token, seal, execute, index = (packet[key] for key in ("token", "seal", "execute", "index"))
    if (not isinstance(token, str) or not 1 <= len(token) <= 4096
            or not isinstance(seal, str) or not re.fullmatch(r"sha256:[0-9a-f]{64}", seal)
            or type(execute) is not bool or type(index) is not int or not 1 <= index <= 3):
        raise ValueError("invalid Artificer trial packet")
    supplied = packet.get("witness")
    witness = None
    key = f"trial.order.{index}"
    if supplied is not None:
        if (not isinstance(supplied, dict) or set(supplied) != {"contract_id", "event"}
                or not isinstance(supplied["contract_id"], str) or not SYNTHETIC_ID.fullmatch(supplied["contract_id"])
                or not isinstance(supplied["event"], dict)):
            raise ValueError("invalid Artificer craft witness")
        witness = VerifiedOrderCraft(scope, supplied["contract_id"], supplied["event"])
        action = "CONTRACT_FULFILL"
        expected = {"contract_id": witness.contract_id}
        key += ".fulfill"
    else:
        action = "CRAFT"
        expected = {"recipe_id": "power_cell", "grade": "SOUND"}
        key += ".craft"

    def authorize_wire(verb, args):
        if verb != "COMMIT" or args != {"operation": action, **expected}:
            raise OrderProbeFailure("WIRE_NOT_EXACT")
        return key, action

    for name in ("NOEMA_TOKEN", "NOEMA_WORLD_ID", "NOEMA_CONFIG_DIR", "NOEMA_ADMIN_TOKEN", "NOEMA_SERVER"):
        os.environ.pop(name, None)
    transcript, envelope = [], {}
    transport = fixture_transport(origin, scope, token, seal, execute, transcript,
                                  replay_wire=envelope, action_validator=authorize_wire)
    observed = None

    def capture_observation(method, url, body=None, token=None, headers=None):
        nonlocal observed
        try:
            reply = transport(method, url, body, token, headers)
        except ValueError as error:
            if isinstance(error, OrderProbeFailure):
                raise
            raise OrderProbeFailure("TRANSPORT_VALIDATION") from error
        if isinstance(body, dict) and body.get("command") == "OBSERVE":
            observed = reply.get("observation")
        return reply

    with TemporaryDirectory(prefix="noema-artificer-orders-") as directory:
        config = Path(directory)
        save_credential(StoredCredential(
            access_token=token, server=packet["url"], world_id=scope.world_id,
            player_id=scope.player_id, controller_id=scope.controller_id,
        ), config)
        client = NoemaClient(
            server=packet["url"], config_home=config, transport="http", world_id=scope.world_id,
            admin_token=FIXTURE_ADMIN, policy=ClientPolicy(allowed_actions=[action]),
            http=capture_observation,
        )
        decision = propose_artificer_order(client, scope, packet["public_frame"], witness=witness, fixture_opt_in=True)
        if decision is None:
            if execute:
                if not isinstance(observed, dict):
                    raise OrderProbeFailure("OBSERVATION_UNAVAILABLE")
                if not _same_anchor_head(observed, packet["public_frame"]):
                    frame = packet["public_frame"]
                    if (frame.get("watch_live"), frame.get("projection"), frame.get("world_status")) != (
                        "watch-live/1.0", "public", "ACTIVE"
                    ):
                        raise OrderProbeFailure("WATCH_FRAME_CONTRACT_MISMATCH")
                    if frame.get("freshness") != "live":
                        raise OrderProbeFailure("WATCH_FRAME_NONLIVE")
                    if frame.get("world_id") != observed.get("world_id"):
                        raise OrderProbeFailure("WATCH_WORLD_MISMATCH")
                    if frame.get("sequence") != observed.get("sequence"):
                        raise OrderProbeFailure("WATCH_SEQUENCE_MISMATCH")
                    if frame.get("cycle") != observed.get("cycle"):
                        raise OrderProbeFailure("WATCH_CYCLE_MISMATCH")
                    if observed.get("in_world") is not True or (observed.get("location") or {}).get("room_id") != "room.anchor":
                        raise OrderProbeFailure("OBSERVATION_NOT_AT_ANCHOR")
                    raise OrderProbeFailure("WATCH_ANCHOR_MISMATCH")
                offers = observed.get("affordances")
                if not isinstance(offers, list) or not all(isinstance(row, dict) for row in offers):
                    raise OrderProbeFailure("INVALID_AFFORDANCES")
                if not _signed_orders(observed, offers):
                    raise OrderProbeFailure("NO_SIGNED_ORDER")
                if witness is None and not _can_craft(observed, offers):
                    raise OrderProbeFailure("CRAFT_NOT_AVAILABLE")
                raise OrderProbeFailure("NO_GROUNDED_DELIVERY" if witness else "NO_GROUNDED_CRAFT")
            return {"decision": "abstain", "wire": transcript}
        if not execute or decision.proposal.action != action:
            raise ValueError("unexpected Artificer proposal or phase")
        outcome = client.act(decision.proposal, idempotency_key=key, request_id=key)
        if not outcome.ok or outcome.request_id != key or not outcome.settled:
            code = (outcome.error or {}).get("code", "UNSETTLED")
            if not isinstance(code, str) or not re.fullmatch(r"[A-Z_]{1,50}", code):
                code = "UNSETTLED"
            return {"decision": "refused", "code": code, "wire": transcript}
        return {"decision": "executed", "action": action, "contract_id": decision.contract_id,
                "org_id": decision.org_id, "request_id": key, "wire": transcript, "envelope": envelope}


if __name__ == "__main__":
    try:
        print(json.dumps(run(read_order_packet())))
    except OrderProbeFailure as error:
        print(error.code, file=sys.stderr)
        sys.exit(1)
    except Exception as error:
        print(type(error).__name__, file=sys.stderr)
        sys.exit(1)
