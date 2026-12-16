"""Decide one annex intent from the authenticated, isolated fixture projection.

The caller authenticates and scopes the observation. This module never sends an
intent. A transport must durably reconcile any outstanding command before it
uses a later decision. Ownership, role and transition checks remain in Writer.
"""

from hashlib import sha256
import json
import re

SCHEMA = "annex-initiative-observation/1"
SCOPE_FIELDS = ("world_id", "genesis_id", "player_id", "controller_id")
WORLD = re.compile(r"test\.hosted-canonical\.fixture-commission-[a-f0-9]{10}")
GENESIS = "fixture.genesis.annex"
PROJECT = "project.test.1"
SITE = "room.origin"
TASK = "task.annex.assemble"
MATERIAL = "FERROUS_ORE"
GRADE = "REFINED"
RESOURCE = "resource.ferrous_ore.refined"
MATERIAL_COST = 2
MIN_WORK_ORDERS = 2
MIN_UNSERVED_ROOMS = 2
LIFECYCLE = "/v1/fixture/annex-lifecycle"
COMMISSION = "/v1/fixture/annex-commission"
OWNER_OPS = frozenset({
    "PROJECT_PROPOSE", "PROJECT_AUTHORIZE", "PROJECT_FUND", "TASK_ASSIGN",
    "PROJECT_VALIDATE", "PROJECT_COMMISSION", "TASK_REASSIGN",
})
COLLABORATOR_OPS = frozenset({"COLLABORATOR_JOIN", "TASK_ACCEPT", "TASK_PROGRESS", "TASK_READY", "TASK_RENEW", "TASK_COMPLETE"})
PROJECT_STATES = frozenset({"PROPOSED", "AUTHORIZED", "FUNDED", "IN_PROGRESS", "VALIDATING", "COMMISSIONED"})
TASK_STATES = frozenset({"ASSIGNED", "ACCEPTED", "IN_PROGRESS", "COMPLETED"})
CHECKPOINT_FIELDS = frozenset(SCOPE_FIELDS) | {
    "schema", "revision", "sequence", "topology_revision", "role", "site", "materials", "capabilities", "project",
}


def _counter(value):
    return type(value) is int and 0 <= value <= 2**53 - 1


def _identifier(value):
    return isinstance(value, str) and re.fullmatch(r"[a-zA-Z0-9_.:-]{1,128}", value) is not None


def _encode(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def _digest(value):
    return sha256(_encode(value)).hexdigest()


def _result(reason, memory=None, intent=None):
    return {"reason": reason, "memory": memory, "intent": intent}


def _project_valid(project):
    if project is None:
        return True
    if (not isinstance(project, dict) or project.get("project_id") != PROJECT
            or not _counter(project.get("revision")) or project["revision"] == 0
            or project.get("state") not in PROJECT_STATES
            or type(project.get("collaborator_joined")) is not bool
            or type(project.get("validation_passed")) is not bool
            or "task" not in project or "reservation" not in project):
        return False
    task = project["task"]
    reservation = project["reservation"]
    if "recovery" in project:
        recovery = project["recovery"]
        if (not isinstance(recovery, dict) or set(recovery) != {"status", "event_id", "sequence"}
                or recovery["status"] not in ("COLLABORATOR_DEPARTED", "ASSIGNMENT_LEASE_EXPIRED")
                or not _counter(recovery["sequence"])
                or not isinstance(recovery["event_id"], str)
                or not re.fullmatch(r"[a-zA-Z0-9_.:-]{1,256}", recovery["event_id"])):
            return False
    return (
        (task is None or isinstance(task, dict) and task.get("task_id") == TASK
         and task.get("state") in TASK_STATES and type(task.get("assigned_to_self")) is bool
         and (("lease_status" not in task and "renewal_due" not in task)
              or task.get("lease_status") in ("ACTIVE", "EXPIRED") and type(task.get("renewal_due")) is bool)
         and ("recovered_assignment" not in task or task["recovered_assignment"] is True))
        and (reservation is None or isinstance(reservation, dict) and reservation.get("resource_id") == RESOURCE
             and reservation.get("material") == MATERIAL and reservation.get("grade") == GRADE
             and all(_counter(reservation.get(field)) for field in ("reserved", "consumed", "released", "remaining")))
    )


def _scope_valid(scope):
    return (isinstance(scope, dict) and set(scope) == set(SCOPE_FIELDS)
            and all(_identifier(scope[field]) for field in SCOPE_FIELDS)
            and WORLD.fullmatch(scope["world_id"]) is not None and scope["genesis_id"] == GENESIS)


def _checkpoint_valid(checkpoint, role_ops):
    if (set(checkpoint) != CHECKPOINT_FIELDS or checkpoint.get("schema") != SCHEMA
            or not all(_counter(checkpoint.get(field)) for field in ("revision", "sequence", "topology_revision"))
            or not isinstance(checkpoint.get("capabilities"), list)
            or any(not isinstance(op, str) or op not in role_ops for op in checkpoint["capabilities"])
            or len(set(checkpoint["capabilities"])) != len(checkpoint["capabilities"])
            or "project" not in checkpoint or not _project_valid(checkpoint["project"])):
        return False
    site, materials = checkpoint.get("site"), checkpoint.get("materials")
    if (not isinstance(site, dict) or site.get("room_id") not in (SITE, None)
            or not all(type(site.get(field)) is bool for field in ("visible", "co_located"))
            or ((site["visible"] or site["co_located"]) and site.get("room_id") != SITE)
            or not isinstance(materials, dict) or set(materials) != {"material", "grade", "available", "required"}
            or not _counter(materials.get("available")) or not _counter(materials.get("required"))
            or materials.get("material") != MATERIAL or materials.get("grade") != GRADE
            or materials.get("required") != MATERIAL_COST):
        return False
    capacity, demand = site.get("capacity"), site.get("demand")
    return (
        isinstance(capacity, dict) and _counter(capacity.get("existing_ready_workshops"))
        and type(capacity.get("annex_available")) is bool
        and isinstance(demand, dict)
        and all(_counter(demand.get(field)) for field in (
            "public_room_count", "public_rooms_without_ready_workshop", "pending_work_orders",
        ))
        and demand["public_rooms_without_ready_workshop"] <= demand["public_room_count"]
    )


def _opportunity(checkpoint):
    site = checkpoint["site"]
    demand = site["demand"]
    if demand["public_rooms_without_ready_workshop"] < MIN_UNSERVED_ROOMS:
        return "insufficient_productive_coverage", None
    if demand["pending_work_orders"] < MIN_WORK_ORDERS:
        return "insufficient_observed_demand", None
    if checkpoint["materials"]["available"] < MATERIAL_COST:
        return "unaffordable_refined_ferrous_quote", None
    return "observed_workshop_need", {
        "kind": "commission_workshop_annex",
        "room_id": SITE,
        "capability": "PROJECT_PROPOSE",
        "observed_sequence": checkpoint["sequence"],
        "unserved_public_rooms": demand["public_rooms_without_ready_workshop"],
        "pending_work_orders": demand["pending_work_orders"],
        "quoted_material": {"material": MATERIAL, "grade": GRADE, "amount": MATERIAL_COST},
    }


def _held(reservation, *, consumed):
    return reservation == {
        "resource_id": RESOURCE, "material": MATERIAL, "grade": GRADE,
        "reserved": MATERIAL_COST, "consumed": consumed, "released": 0, "remaining": MATERIAL_COST - consumed,
    }


def _owner_phase(project, materials):
    state, task, reservation = project["state"], project["task"], project["reservation"]
    if state == "PROPOSED" and task is None and reservation is None:
        return "PROJECT_AUTHORIZE"
    if state == "AUTHORIZED" and task is None and reservation is None and materials["available"] >= MATERIAL_COST:
        return "PROJECT_FUND"
    if state == "FUNDED" and project["collaborator_joined"] and task is None and _held(reservation, consumed=0):
        return "TASK_ASSIGN"
    if (state == "IN_PROGRESS" and task and task["state"] == "IN_PROGRESS"
            and "recovery" in project and not task.get("recovered_assignment") and _held(reservation, consumed=0)):
        return "TASK_REASSIGN"
    complete = (project["collaborator_joined"] and task is not None and task["state"] == "COMPLETED"
                and not task["assigned_to_self"] and _held(reservation, consumed=MATERIAL_COST))
    if state == "IN_PROGRESS" and complete:
        return "PROJECT_VALIDATE"
    if state == "VALIDATING" and complete and project["validation_passed"]:
        return "PROJECT_COMMISSION"
    return None


def _collaborator_phase(project):
    state, task, reservation = project["state"], project["task"], project["reservation"]
    if not _held(reservation, consumed=0):
        return None
    if state == "FUNDED" and not project["collaborator_joined"] and task is None:
        return "COLLABORATOR_JOIN"
    if (state == "IN_PROGRESS" and project["collaborator_joined"] and task is not None
            and not task["assigned_to_self"]
            and project.get("recovery", {}).get("status") == "ASSIGNMENT_LEASE_EXPIRED"):
        return "TASK_READY"
    if not project["collaborator_joined"] or task is None or not task["assigned_to_self"]:
        return None
    if task.get("lease_status") == "EXPIRED":
        return None
    if task.get("lease_status") == "ACTIVE" and task.get("renewal_due"):
        return "TASK_RENEW"
    if state == "IN_PROGRESS" and task.get("recovered_assignment"):
        return {"ASSIGNED": "TASK_ACCEPT", "ACCEPTED": "TASK_PROGRESS",
                "IN_PROGRESS": "TASK_COMPLETE"}.get(task["state"])
    return {
        ("FUNDED", "ASSIGNED"): "TASK_ACCEPT",
        ("FUNDED", "ACCEPTED"): "TASK_PROGRESS",
        ("IN_PROGRESS", "IN_PROGRESS"): "TASK_COMPLETE",
    }.get((state, task["state"]))


def _intent(checkpoint, scope, operation):
    project = checkpoint["project"]
    packet = {
        "world_id": scope["world_id"], "genesis_id": scope["genesis_id"],
        "expected_revision": checkpoint["revision"], "expected_sequence": checkpoint["sequence"],
        "project_id": PROJECT, "project_revision": project["revision"] if project else 0,
        "topology_revision": checkpoint["topology_revision"],
    }
    route = COMMISSION if operation == "PROJECT_COMMISSION" else LIFECYCLE
    if route == LIFECYCLE:
        packet["operation"] = operation
    packet["idempotency_key"] = "orin.annex." + _digest([scope, route, packet])[:40]
    return {"route": route, "packet": packet}


def decide(checkpoint, expected_scope, prior=None):
    """Return one immutable intent or wait, plus private goal evidence and cursor."""
    if (not _scope_valid(expected_scope) or not isinstance(checkpoint, dict)
            or any(checkpoint.get(field) != expected_scope[field] for field in SCOPE_FIELDS)):
        return _result("scope_mismatch", prior)
    try:
        role = checkpoint.get("role")
        role_ops = {"OWNER": OWNER_OPS, "COLLABORATOR": COLLABORATOR_OPS}.get(role)
        if not role_ops or not _checkpoint_valid(checkpoint, role_ops):
            return _result("invalid_checkpoint", prior)
        coordinates = [checkpoint["revision"], checkpoint["sequence"], checkpoint["topology_revision"]]
        fingerprint = _digest(checkpoint)
        if prior is not None:
            if prior.get("scope") != expected_scope or prior.get("role") != role:
                return _result("memory_scope_mismatch", prior)
            old = prior.get("coordinates")
            if not isinstance(old, list) or len(old) != 3 or not all(_counter(value) for value in old):
                return _result("invalid_memory", prior)
            if (any(current < last for current, last in zip(coordinates, old))
                    or coordinates[0] == old[0] and fingerprint != prior.get("fingerprint")):
                return _result("stale_or_conflicting_checkpoint", prior)
        memory = {
            "scope": dict(expected_scope), "role": role, "coordinates": coordinates,
            "fingerprint": fingerprint, "goal": prior.get("goal") if prior is not None else None,
        }
        project, site = checkpoint["project"], checkpoint["site"]
        if project and project.get("recovery") and project["recovery"]["sequence"] > checkpoint["sequence"]:
            return _result("invalid_recovery_evidence", prior)
        if project is not None and project["state"] == "COMMISSIONED":
            return _result("commissioned", memory)
        if not (site["visible"] and site["co_located"] and site["capacity"]["annex_available"]):
            return _result("site_unavailable", memory)
        if coordinates[2] != 4:
            return _result("unsupported_fixture_topology", memory)
        if project is None:
            if role != "OWNER" or "PROJECT_PROPOSE" not in checkpoint["capabilities"]:
                return _result("waiting_for_eligible_proposer", memory)
            reason, goal = _opportunity(checkpoint)
            if goal is None:
                return _result(reason, memory)
            memory["goal"] = memory["goal"] or goal
            return _result(reason, memory, _intent(checkpoint, expected_scope, "PROJECT_PROPOSE"))
        if role == "OWNER":
            operation = _owner_phase(project, checkpoint["materials"])
        else:
            operation = _collaborator_phase(project)
        if operation is None or operation not in checkpoint["capabilities"]:
            return _result("waiting_for_authorized_work", memory)
        return _result("observed_project_work", memory, _intent(checkpoint, expected_scope, operation))
    except (AttributeError, RecursionError, TypeError, ValueError):
        return _result("invalid_checkpoint_or_memory", prior)
