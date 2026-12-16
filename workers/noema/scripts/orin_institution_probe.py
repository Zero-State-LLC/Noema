"""Run one explicit Orin choice through the pinned SDK in a disposable Workerd world."""
import http.client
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
from noema_orin.scope import PersistenceScope

ISOLATED_PATH = "/v1/operator/test-world/command"
DISCOVERY_PATH = "/.well-known/noema-agent.json"
ACTION_KEY = "form"
# The pinned SDK checks for a JWT-shaped isolated admin header. This local
# placeholder is consumed by the adapter and never sent to the Worker.
FIXTURE_ADMIN = "fixture.operator.scope"
LIMIT = 131_072


def read_packet():
    raw = sys.stdin.buffer.read(LIMIT + 1)
    if len(raw) > LIMIT:
        raise ValueError("fixture packet exceeds byte limit")
    packet = json.loads(raw)
    if not isinstance(packet, dict) or set(packet) != {
        "url", "scope", "token", "seal", "public_frame", "execute",
    }:
        raise ValueError("unexpected fixture packet fields")
    return packet


def fixture_transport(origin, scope, signed_token, seal, execute, transcript):
    def request(method, url, body=None, token=None, headers=None):
        target = urlsplit(url)
        if (target.scheme != "http" or target.netloc != origin.netloc
                or target.query or target.fragment or target.username or target.password):
            raise ValueError("fixture SDK request escaped its configured origin")
        path = target.path
        outgoing = {"accept": "application/json", "content-type": "application/json"}
        encoded = None
        if method == "GET" and path == DISCOVERY_PATH and body is None and token is None:
            transcript.append("DISCOVERY")
        elif method == "POST" and path == ISOLATED_PATH and isinstance(body, dict):
            incoming = {key.lower(): value for key, value in (headers or {}).items()}
            if token != signed_token or incoming.get("x-noema-admin-token") != FIXTURE_ADMIN:
                raise ValueError("fixture SDK identity did not match admission")
            if body.get("world_id") != scope.world_id or body.get("protocol_version", "1") != "1":
                raise ValueError("fixture command scope does not match")
            verb = body.get("command")
            args = body.get("arguments")
            if verb == "OBSERVE":
                if args != {"observation_schema": "noema.hosted-observation/1"} or "OBSERVE" in transcript:
                    raise ValueError("fixture requires one negotiated observation")
                transcript.append(verb)
            elif verb == "COMMIT" and execute and isinstance(args, dict):
                if (args.get("operation") != "ORG_CREATE" or args.get("name") != "Chargeworks"
                        or set(args) != {"operation", "name", "charter"}
                        or body.get("idempotency_key") != ACTION_KEY or body.get("request_id") != ACTION_KEY
                        or transcript[-1:] != ["OBSERVE"]):
                    raise ValueError("fixture cannot dispatch this action")
                transcript.append("ORG_CREATE")
            else:
                raise ValueError("fixture command denied")
            path = "/v1/command"
            outgoing["authorization"] = "Bearer " + signed_token
            outgoing["x-noema-seal"] = seal
            encoded = json.dumps(body).encode()
            if len(encoded) > 8192:
                raise ValueError("fixture request exceeds byte limit")
        else:
            raise ValueError("fixture SDK route denied")

        connection = http.client.HTTPConnection("127.0.0.1", origin.port, timeout=5)
        try:
            connection.request(method, path, encoded, outgoing)
            response = connection.getresponse()
            raw = response.read(LIMIT + 1)
            if len(raw) > LIMIT or 300 <= response.status < 400:
                raise ValueError("fixture response escaped its wire bounds")
            result = json.loads(raw)
            if not isinstance(result, dict):
                raise ValueError("fixture response must be an object")
            if response.status >= 400:
                result["_http_status"] = response.status
            return result
        finally:
            connection.close()

    return request


def run(packet):
    from noema_orin.institution_demand import propose_chargeworks

    origin = urlsplit(packet["url"])
    if (origin.scheme != "http" or origin.hostname != "127.0.0.1" or origin.port is None
            or origin.netloc != f"127.0.0.1:{origin.port}" or origin.path not in ("", "/")
            or origin.fragment or origin.query):
        raise ValueError("invalid disposable Workerd origin")
    scope = PersistenceScope(**packet["scope"])
    if (not re.fullmatch(r"test\.hosted-canonical\.receipt-[0-9a-f]{10}", scope.world_id)
            or scope.genesis_id != "fixture.genesis.institution-e"):
        raise ValueError("invalid institution fixture scope")
    token = packet["token"]
    seal = packet["seal"]
    execute = packet["execute"]
    if (not isinstance(token, str) or not 1 <= len(token) <= 4096
            or not isinstance(seal, str) or not re.fullmatch(r"sha256:[0-9a-f]{64}", seal)
            or type(execute) is not bool):
        raise ValueError("invalid fixture credentials or mode")
    for key in ("NOEMA_TOKEN", "NOEMA_WORLD_ID", "NOEMA_CONFIG_DIR", "NOEMA_ADMIN_TOKEN", "NOEMA_SERVER"):
        os.environ.pop(key, None)

    transcript = []
    with TemporaryDirectory(prefix="noema-typed-institution-") as directory:
        config = Path(directory)
        save_credential(StoredCredential(
            access_token=token, server=packet["url"], world_id=scope.world_id,
            player_id=scope.player_id, controller_id=scope.controller_id,
        ), config)
        client = NoemaClient(
            server=packet["url"], config_home=config, transport="http", world_id=scope.world_id,
            admin_token=FIXTURE_ADMIN, policy=ClientPolicy(allowed_actions=["ORG_CREATE"]),
            http=fixture_transport(origin, scope, token, seal, execute, transcript),
        )
        proposal = propose_chargeworks(client, scope, packet["public_frame"], fixture_opt_in=True)
        if proposal is None:
            if execute:
                raise ValueError("execution fixture expected a grounded proposal")
            return {"decision": "abstain", "wire": transcript}
        if proposal.action != "ORG_CREATE" or not execute:
            raise ValueError("unexpected proposed action or phase")
        outcome = client.act(proposal, idempotency_key=ACTION_KEY, request_id=ACTION_KEY)
        if not outcome.ok or not outcome.settled or outcome.request_id != ACTION_KEY:
            raw_code = (outcome.error or {}).get("code", "UNSETTLED")
            code = raw_code if isinstance(raw_code, str) and re.fullmatch(r"[A-Z_]{1,50}", raw_code) else "UNSETTLED"
            return {"decision": "refused", "code": code, "wire": transcript}
        return {"decision": "formed", "request_id": ACTION_KEY, "wire": transcript}


if __name__ == "__main__":
    try:
        print(json.dumps(run(read_packet())))
    except Exception as error:
        print(type(error).__name__, file=sys.stderr)
        sys.exit(1)
