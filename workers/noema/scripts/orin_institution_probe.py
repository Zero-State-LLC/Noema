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
QUARRY = "entity.acceptance-source"
WILLINGNESS = "I can serve as Quartermaster."
ACTION_KEYS = {
    ("COMMIT", "ORG_CREATE"): "form",
    ("COMMIT", "HARVEST"): "fund",
    ("BUILD", "CONSTRUCT"): "build",
    ("BUILD", "BUILD_CONTRIBUTE"): "commission",
}
# The pinned SDK checks for a JWT-shaped isolated admin header. This local
# placeholder is consumed by the adapter and never sent to the Worker.
FIXTURE_ADMIN = "fixture.operator.scope"
LIMIT = 131_072


def read_packet():
    raw = sys.stdin.buffer.read(LIMIT + 1)
    if len(raw) > LIMIT:
        raise ValueError("fixture packet exceeds byte limit")
    packet = json.loads(raw)
    required = {"url", "scope", "token", "seal", "public_frame", "execute"}
    if not isinstance(packet, dict) or not required <= set(packet) <= required | {"service", "beneficiary", "staffing", "application"}:
        raise ValueError("unexpected fixture packet fields")
    return packet


def fixture_action_key(verb, args, service, beneficiary=None, staffing=None, application=None):
    if not isinstance(args, dict):
        raise ValueError("fixture command arguments must be an object")
    operation = args.get("operation")
    if application is not None:
        recipient = application["membership_event"]["payload"]["authorized_by"]
        if verb == "MESSAGE" and args == {"recipient_id": recipient, "text": WILLINGNESS}:
            return "offer-willingness"
        raise ValueError("fixture application requires the scoped founder recipient")
    if staffing is not None:
        if verb == "COMMIT" and args == staffing["arguments"]:
            return "voluntary-join" if operation == "ORG_JOIN" else "grant"
        raise ValueError("fixture staffing requires the exact scoped operation")
    if beneficiary is not None:
        if verb == "RECHARGE" and args == {"entity_id": beneficiary["entity_id"]}:
            return beneficiary["request_id"]
        raise ValueError("fixture recharge is bound to the commissioned generator")
    if service is None:
        if (verb == "COMMIT" and operation == "ORG_CREATE" and args.get("name") == "Chargeworks"
                and set(args) == {"operation", "name", "charter"}):
            return ACTION_KEYS[verb, operation]
        raise ValueError("fixture cannot dispatch this formation action")

    witness = service.get("construction_event")
    if witness is not None:
        if service.get("contribution_supply") is True:
            if verb == "COMMIT" and args == {"operation": "HARVEST", "entity_id": QUARRY, "amount": 1}:
                return "contribution-material"
            raise ValueError("fixture personal supply is bound to one unit from the local source")
        expected_entity = witness["payload"]["entity_id"]
        if (verb == "BUILD" and operation == "BUILD_CONTRIBUTE"
                and args == {"operation": "BUILD_CONTRIBUTE", "entity_id": expected_entity}):
            return ACTION_KEYS[verb, operation]
        raise ValueError("fixture contribution is bound to the settled scaffold")
    authority = args.get("acting_for") == service["org_id"] and args.get("office_id") == service["office_id"]
    if (verb == "COMMIT" and operation == "HARVEST" and authority and args.get("entity_id") == QUARRY
            and set(args) == {"operation", "entity_id", "amount", "acting_for", "office_id"}):
        amount = args.get("amount")
        if type(amount) is int and 1 <= amount <= 12:
            return ACTION_KEYS[verb, operation]
    if (verb == "BUILD" and operation == "CONSTRUCT" and authority
            and set(args) == {"operation", "class", "acting_for", "office_id"} and args["class"] == "generator"):
        return ACTION_KEYS[verb, operation]
    raise ValueError("fixture cannot dispatch this service action")


def fixture_transport(origin, scope, signed_token, seal, execute, transcript, service=None, replay_wire=None,
                      beneficiary=None, staffing=None, application=None, action_validator=None,
                      replay_before_observe=False):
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
            elif execute and (transcript[-1:] == ["OBSERVE"] or (
                replay_before_observe and action_validator is not None and not transcript
            )):
                if action_validator is not None:
                    key, operation = action_validator(verb, args)
                    record_envelope = True
                else:
                    key = fixture_action_key(verb, args, service, beneficiary, staffing, application)
                    if application is not None:
                        operation = "MESSAGE"
                    else:
                        operation = "RECHARGE" if beneficiary is not None else args["operation"]
                    record_envelope = (
                        operation in {"BUILD_CONTRIBUTE", "RECHARGE", "ORG_JOIN", "ORG_OFFICE_ASSIGN", "MESSAGE"}
                        or (operation == "HARVEST" and service and service.get("contribution_supply") is True)
                    )
                if body.get("idempotency_key") != key or body.get("request_id") != key:
                    raise ValueError("fixture request identity does not match")
                if record_envelope:
                    sequence = body.get("client_action_sequence")
                    if replay_wire is None or type(sequence) is not int or sequence < 1:
                        raise ValueError("fixture requires the SDK completion sequence")
                    replay_wire.update(body)
                transcript.append(operation)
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
    service = packet.get("service")
    if service is not None and (
        not isinstance(service, dict) or not {"org_id", "office_id"} <= set(service)
        or set(service) - {"org_id", "office_id", "construction_event", "contribution_supply"}
        or ("contribution_supply" in service
            and (service["contribution_supply"] is not True or "construction_event" not in service))
        or any(not isinstance(service[key], str) or not re.fullmatch(r"[a-zA-Z0-9_.:-]{1,128}", service[key])
               for key in ("org_id", "office_id"))
    ):
        raise ValueError("invalid service fixture scope")
    beneficiary = packet.get("beneficiary")
    if beneficiary is not None and (
        service is not None or not isinstance(beneficiary, dict)
        or set(beneficiary) != {"entity_id", "request_id"}
        or not isinstance(beneficiary["entity_id"], str)
        or not re.fullmatch(r"[a-zA-Z0-9_.:-]{1,128}", beneficiary["entity_id"])
        or beneficiary["request_id"] not in ("first-service", "second-service")
    ):
        raise ValueError("invalid beneficiary fixture scope")
    staffing = packet.get("staffing")
    if staffing is not None:
        args = staffing.get("arguments") if isinstance(staffing, dict) else None
        if (service is not None or beneficiary is not None or not isinstance(args, dict)
                or set(staffing) != {"arguments"}):
            raise ValueError("invalid staffing fixture scope")
        operation = args.get("operation")
        allowed_keys = {"org_id"} if operation == "ORG_JOIN" else {"office_id", "agent_id"}
        if (operation not in ("ORG_JOIN", "ORG_OFFICE_ASSIGN") or set(args) != {"operation"} | allowed_keys
                or any(not isinstance(args[key], str) or not re.fullmatch(r"[a-zA-Z0-9_.:-]{1,128}", args[key])
                       for key in allowed_keys)):
            raise ValueError("invalid staffing fixture operation")
    application = packet.get("application")
    if application is not None:
        event = application.get("membership_event") if isinstance(application, dict) else None
        payload = event.get("payload") if isinstance(event, dict) else None
        if (any(value is not None for value in (service, beneficiary, staffing))
                or not isinstance(payload, dict) or set(application) != {"membership_event"}
                or event.get("event_type") != "ORG_MEMBER_ADD" or payload.get("agent_id") != scope.player_id
                or not isinstance(payload.get("authorized_by"), str)
                or not re.fullmatch(r"player\.[a-zA-Z0-9_.:-]{1,120}", payload["authorized_by"])):
            raise ValueError("invalid membership witness for fixture application")
    construction = service.get("construction_event") if service else None
    if construction is not None:
        payload = construction.get("payload") if isinstance(construction, dict) else None
        if (not isinstance(payload, dict) or payload.get("owner_id") != service["org_id"]
                or not isinstance(payload.get("entity_id"), str)
                or not re.fullmatch(r"[a-zA-Z0-9_.:-]{1,128}", payload["entity_id"])):
            raise ValueError("invalid construction fixture receipt")
    witness_args = {}
    if application is not None:
        from noema_orin.institution_demand import VerifiedMembershipWitness, propose_chargeworks_application
        propose = propose_chargeworks_application
        actions = ["MESSAGE"]
        witness_args["witness"] = VerifiedMembershipWitness(scope, application["membership_event"])
    elif staffing is not None:
        from noema_orin.institution_demand import propose_chargeworks_staffing
        propose = propose_chargeworks_staffing
        actions = [staffing["arguments"]["operation"]]
    elif beneficiary is not None:
        from noema_orin.institution_demand import propose_public_generator_recharge
        propose = propose_public_generator_recharge
        actions = ["RECHARGE"]
    elif service is None:
        propose = propose_chargeworks
        actions = ["ORG_CREATE"]
    elif construction is None:
        from noema_orin.institution_demand import propose_chargeworks_service
        propose = propose_chargeworks_service
        actions = ["HARVEST", "CONSTRUCT"]
    else:
        from noema_orin.institution_demand import VerifiedConstructionWitness, propose_chargeworks_completion
        propose = propose_chargeworks_completion
        actions = ["BUILD_CONTRIBUTE"]
        if service.get("contribution_supply") is True:
            actions.append("HARVEST")
            witness_args["supply_fixture_opt_in"] = True
        witness_args["witness"] = VerifiedConstructionWitness(scope, construction)
    for key in ("NOEMA_TOKEN", "NOEMA_WORLD_ID", "NOEMA_CONFIG_DIR", "NOEMA_ADMIN_TOKEN", "NOEMA_SERVER"):
        os.environ.pop(key, None)

    transcript = []
    replay_wire = {}
    with TemporaryDirectory(prefix="noema-typed-institution-") as directory:
        config = Path(directory)
        save_credential(StoredCredential(
            access_token=token, server=packet["url"], world_id=scope.world_id,
            player_id=scope.player_id, controller_id=scope.controller_id,
        ), config)
        client = NoemaClient(
            server=packet["url"], config_home=config, transport="http", world_id=scope.world_id,
            admin_token=FIXTURE_ADMIN, policy=ClientPolicy(allowed_actions=actions),
            http=fixture_transport(origin, scope, token, seal, execute, transcript, service, replay_wire, beneficiary, staffing, application),
        )
        proposal = propose(client, scope, packet["public_frame"], fixture_opt_in=True, **witness_args)
        if proposal is None:
            if execute:
                raise ValueError("execution fixture expected a grounded proposal")
            return {"decision": "abstain", "wire": transcript}
        if proposal.action not in actions or not execute:
            raise ValueError("unexpected proposed action or phase")
        if application is not None:
            key = fixture_action_key("MESSAGE", proposal.arguments, None, application=application)
        elif staffing is not None:
            args = {**(proposal.arguments or {}), "operation": proposal.action}
            key = fixture_action_key("COMMIT", args, None, staffing=staffing)
        elif beneficiary is not None:
            key = fixture_action_key("RECHARGE", proposal.arguments, None, beneficiary)
        else:
            verb = "BUILD" if proposal.action in {"CONSTRUCT", "BUILD_CONTRIBUTE"} else "COMMIT"
            key = fixture_action_key(verb, {**(proposal.arguments or {}), "operation": proposal.action}, service)
        outcome = client.act(proposal, idempotency_key=key, request_id=key)
        # Office assignment reports a successful reducer outcome without a
        # settled flag. The hosted parent must prove its independent Writer receipt.
        acknowledged_assignment = (
            staffing is not None and proposal.action == "ORG_OFFICE_ASSIGN" and outcome.settled is False
        )
        if not outcome.ok or (not outcome.settled and not acknowledged_assignment) or outcome.request_id != key:
            raw_code = (outcome.error or {}).get("code", "UNSETTLED")
            code = raw_code if isinstance(raw_code, str) and re.fullmatch(r"[A-Z_]{1,50}", raw_code) else "UNSETTLED"
            return {"decision": "refused", "code": code, "wire": transcript}
        if all(value is None for value in (service, beneficiary, staffing, application)):
            return {"decision": "formed", "request_id": key, "wire": transcript}
        decision = "acknowledged" if acknowledged_assignment else "executed"
        result = {"decision": decision, "action": proposal.action, "request_id": key, "wire": transcript}
        if replay_wire:
            if application is not None:
                name = "application_envelope"
            elif staffing is not None:
                name = "staffing_envelope"
            elif beneficiary is not None:
                name = "recharge_envelope"
            elif service.get("contribution_supply") is True:
                name = "supply_envelope"
            else:
                name = "completion_envelope"
            result[name] = replay_wire
        return result


if __name__ == "__main__":
    try:
        print(json.dumps(run(read_packet())))
    except Exception as error:
        print(type(error).__name__, file=sys.stderr)
        sys.exit(1)
