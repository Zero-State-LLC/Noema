#!/usr/bin/env python3
"""Independent autonomous Controller driven by the real Python `noema-client` SDK (ADR-015 / M2).

Each process owns:
- its own private `config_home` directory (credentials never shared across Controllers),
- its own in-process memory and role decision policy (zero shared cognitive state),
- standard device enrollment (`POST /v1/auth/device` -> `/v1/test/device/approve` -> `/v1/auth/device/token`),
- canonical HTTP `observe()` / `act()` commands through `noema_client.NoemaClient`.

Security & honesty invariants:
- Never prints or returns Bearer tokens, JWTs, approver secrets, or raw device codes.
- Communicates only over loopback `127.0.0.1` against the isolated `test.*` world server.
- Receives only neutral lifecycle triggers over stdin (`enroll`, `step`, `verify_idempotency`,
  `verify_retry`, `resume_from_disk`, `probe_prod_rejection`, `quit`); never receives another
  Controller's state or shared planner instructions.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import socket
import sys
import uuid
from pathlib import Path
from typing import Any

# Enforce strict loopback-only network access inside this worker process.
_ORIGINAL_CONNECT = socket.socket.connect


def _loopback_only_connect(self: socket.socket, address: Any) -> Any:
    host = address[0] if isinstance(address, tuple) and address else ""
    if host not in {"127.0.0.1", "localhost", "::1"}:
        raise RuntimeError(f"non-loopback network access forbidden: {host!r}")
    return _ORIGINAL_CONNECT(self, address)


socket.socket.connect = _loopback_only_connect  # type: ignore[method-assign]

from noema_client import NoemaClient  # noqa: E402
from noema_client._version import __version__ as CLIENT_VERSION  # noqa: E402
from noema_client.actions import advertised  # noqa: E402
from noema_client.config import load_credential  # noqa: E402
from noema_client.errors import NoemaActionRejected  # noqa: E402
from noema_client.seal import SEAL_HEADER, sealed_prompt_hash  # noqa: E402
from noema_client.transport import default_http  # noqa: E402
from noema_client.types import ActionProposal, Observation  # noqa: E402

USER_CODE_RE = re.compile(r"\b([0-9A-F]{4}-[0-9A-F]{4})\b", re.IGNORECASE)


def make_stdio_http() -> Any:
    """HTTP transport over the parent-child stdin/stdout pipe (zero mocks of worker or client).

    Used only when `--transport-mode stdio-http` is selected in a network-restricted
    sandbox where OS policy forbids TCP connect to 127.0.0.1. Every request still runs
    through canonical `worker.fetch(Request, env)` and `NoemaWorldDO` in the parent.
    """
    counter = {"n": 0}

    def _stdio_http(
        method: str,
        url: str,
        body: dict[str, Any] | None = None,
        token: str | None = None,
        headers: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        counter["n"] += 1
        req_id = f"bridge-{counter['n']}"
        frame = {
            "_bridge": "http_request",
            "id": req_id,
            "method": method,
            "url": url,
            "body": body,
            "token": token,
            "headers": headers or {},
        }
        sys.stdout.write(json.dumps(frame) + "\n")
        sys.stdout.flush()
        raw_reply = sys.stdin.readline()
        if not raw_reply:
            raise ConnectionError("stdio HTTP bridge closed before response")
        reply = json.loads(raw_reply)
        if reply.get("_bridge") != "http_response" or reply.get("id") != req_id:
            raise RuntimeError(f"unexpected stdio bridge reply: {reply.get('_bridge')}/{reply.get('id')}")
        payload = reply.get("payload")
        if not isinstance(payload, dict):
            payload = {}
        status = int(reply.get("status") or 200)
        if status >= 400:
            payload = dict(payload)
            payload["_http_status"] = status
        return payload

    return _stdio_http
MEANINGFUL_EVENT_TYPES = frozenset(
    {
        "HARVEST",
        "RESOURCE_HARVESTED",
        "REPAIR",
        "ENTITY_REPAIRED",
        "MOVE",
        "PLAYER_MOVED",
        "MESSAGE",
        "MESSAGE_DELIVERED",
        "BOARD_POSTED",
        "ORG_CREATED",
        "ORG_MEMBER_ADDED",
        "AGREEMENT_FORMED",
        "TRADE_PROPOSED",
        "TRADE_ACCEPTED",
        "RECONSTRUCTED",
    }
)


def _extract_event_types(raw: dict[str, Any] | None) -> list[str]:
    if not isinstance(raw, dict):
        return []
    events = raw.get("events")
    if not isinstance(events, list):
        return []
    out: list[str] = []
    for ev in events:
        if isinstance(ev, dict) and isinstance(ev.get("event_type"), str):
            out.append(ev["event_type"])
    return out


class OfficialClientController:
    """Autonomous per-process Controller using real `noema_client.NoemaClient`."""

    def __init__(
        self,
        *,
        server: str,
        world_id: str,
        config_home: Path,
        role: str,
        label: str,
        approver_secret_env: str | None = None,
        transport_mode: str = "loopback",
    ) -> None:
        self.server = server.rstrip("/")
        self.world_id = world_id
        self.config_home = config_home
        self.role = role
        self.label = label
        self._approver_secret_env = approver_secret_env
        self._transport_mode = transport_mode
        self._http_fn = make_stdio_http() if transport_mode == "stdio-http" else default_http
        self.client: NoemaClient | None = None
        # Strictly private per-process memory (never shared with any other Controller).
        self.memory: dict[str, Any] = {
            "turns": 0,
            "org_created": False,
            "org_id": None,
            "org_member_added": False,
            "agreements_formed": [],
            "trades_accepted": [],
            "visited_rooms": [],
            "board_posts": 0,
        }

    def _approve_test_world_code(self, user_code: str) -> None:
        secret = os.environ.get(self._approver_secret_env or "", "").strip()
        if not secret:
            raise RuntimeError("approver secret env var is not configured")
        res = self._http_fn(
            "POST",
            f"{self.server}/v1/test/device/approve",
            {"user_code": user_code, "world_id": self.world_id},
            None,
            headers={"X-Noema-Test-Approver-Secret": secret},
        )
        status = int(res.get("_http_status") or 200)
        if status >= 400 or res.get("status") != "approved":
            err = res.get("error") if isinstance(res.get("error"), dict) else {}
            raise RuntimeError(
                f"test-world device approve failed (HTTP {status}): {err.get('code') or res.get('status')}"
            )

    def enroll(self) -> dict[str, Any]:
        approved_codes: list[str] = []

        def on_announce(message: str) -> None:
            match = USER_CODE_RE.search(message)
            if match:
                code = match.group(1).upper()
                if code not in approved_codes:
                    self._approve_test_world_code(code)
                    approved_codes.append(code)

        self.config_home.mkdir(parents=True, exist_ok=True)
        os.chmod(self.config_home, 0o700)
        self.client = NoemaClient(
            self.server,
            config_home=self.config_home,
            http=self._http_fn,
            transport="http",
            runtime="noema-client",
        )
        cred = self.client.connect(
            announce=on_announce,
            controller_label=self.label,
            auto_enter=True,
        )
        obs = self.client.observe()
        me = self.client.me()
        return {
            "ok": True,
            "role": self.role,
            "label": self.label,
            "client_style": "official-client",
            "client_version": CLIENT_VERSION,
            "player_id": cred.player_id or me.get("player_id"),
            "controller_id": cred.controller_id or me.get("controller_id"),
            "provenance": me.get("provenance"),
            "world_id": me.get("world_id") or self.world_id,
            "cycle": obs.cycle,
            "sequence": obs.sequence,
            "in_world": bool(obs.in_world),
            "approved_user_codes": len(approved_codes),
            "config_home": str(self.config_home),
        }

    def resume_from_disk(self, *, expected_player_id: str | None = None, expected_controller_id: str | None = None) -> dict[str, Any]:
        """Instantiate a fresh NoemaClient reading ONLY the persisted private credential file."""
        self.client = NoemaClient(
            self.server,
            config_home=self.config_home,
            http=self._http_fn,
            transport="http",
            runtime="noema-client",
        )
        # Never re-enroll on restart: if credential were missing, fail closed.
        def forbid_reenroll(message: str) -> None:
            if USER_CODE_RE.search(message):
                raise RuntimeError("unexpected device re-enrollment during restart recovery")

        cred = self.client.connect(announce=forbid_reenroll, auto_enter=False)
        me = self.client.me()
        obs = self.client.observe()
        player_id = cred.player_id or me.get("player_id")
        controller_id = cred.controller_id or me.get("controller_id")
        identity_preserved = (
            (expected_player_id is None or player_id == expected_player_id)
            and (expected_controller_id is None or controller_id == expected_controller_id)
        )
        # Execute a real canonical action immediately after restart to verify resumed authority.
        proposal = self._choose_primary_action(obs)
        try:
            act_res = self.client.act(proposal)
        except NoemaActionRejected:
            proposal = self._choose_safe_advertised_action(
                obs,
                board_text=f"{self.role} resumed after controller restart on cycle {obs.cycle}",
            )
            act_res = self.client.act(proposal)
        if not act_res.ok:
            obs = self.client.observe()
            proposal = self._choose_safe_advertised_action(
                obs,
                board_text=f"{self.role} resumed after controller restart on cycle {obs.cycle}",
            )
            act_res = self.client.act(proposal)
        ev_types = _extract_event_types(act_res.raw)
        return {
            "ok": bool(identity_preserved and obs.in_world and act_res.ok),
            "identity_preserved": identity_preserved,
            "in_world": bool(obs.in_world),
            "player_id": player_id,
            "controller_id": controller_id,
            "cycle": act_res.observation.get("cycle") if isinstance(act_res.observation, dict) else obs.cycle,
            "sequence": act_res.observation.get("sequence") if isinstance(act_res.observation, dict) else obs.sequence,
            "post_restart_action": proposal.action,
            "post_restart_action_ok": bool(act_res.ok),
            "post_restart_events": ev_types,
            "error": act_res.error,
        }

    def _find_resource_node(self, obs: Observation) -> str | None:
        for ent in obs.entities:
            if isinstance(ent, dict) and str(ent.get("entity_type") or "").upper() == "RESOURCE_NODE":
                stock = ent.get("stock_amount")
                if stock is None or (isinstance(stock, (int, float)) and stock > 0):
                    eid = ent.get("entity_id")
                    if isinstance(eid, str) and eid:
                        return eid
        return None

    def _find_damaged_infra(self, obs: Observation) -> str | None:
        for ent in obs.entities:
            if isinstance(ent, dict) and str(ent.get("entity_type") or "").upper() == "INFRASTRUCTURE":
                cond = ent.get("condition")
                if isinstance(cond, (int, float)) and cond < 100:
                    eid = ent.get("entity_id")
                    if isinstance(eid, str) and eid:
                        return eid
        return None

    def _find_exit_direction(self, obs: Observation, prefer_room: str | None = None) -> str | None:
        exits = (obs.location or {}).get("exits") or []
        for ex in exits:
            if isinstance(ex, dict) and prefer_room and ex.get("to_room_id") == prefer_room and ex.get("direction"):
                return str(ex["direction"])
        for ex in exits:
            if isinstance(ex, dict) and ex.get("direction"):
                return str(ex["direction"])
        return None

    def _find_peer(self, obs: Observation) -> str | None:
        for peer in obs.players_here:
            if isinstance(peer, dict):
                pid = peer.get("player_id")
                if isinstance(pid, str) and pid and pid != obs.self_id:
                    return pid
        return None

    def _find_incoming_trade(self, obs: Observation) -> str | None:
        for tr in obs.trades:
            if (
                isinstance(tr, dict)
                and tr.get("status") == "OPEN"
                and tr.get("role") == "counterparty"
                and isinstance(tr.get("trade_id"), str)
                and tr["trade_id"] not in self.memory["trades_accepted"]
            ):
                return tr["trade_id"]
        return None

    def _choose_safe_advertised_action(self, obs: Observation, *, board_text: str) -> ActionProposal:
        """Choose an advertised, budget-safe action for fallback, retry, or idempotency checks."""
        budgets = obs.resources or {}
        energy = int(budgets.get("energy") or 0)
        compute = int(budgets.get("compute") or 0)
        storage = int(budgets.get("storage") or 0)
        occupied_hold = max(0, 16 - storage)
        attention = int(budgets.get("attention") or 0)

        resource_node = self._find_resource_node(obs)
        if resource_node and advertised(obs, "HARVEST") and energy >= 2 and compute >= 1 and storage >= 1:
            amt = 3 if storage >= 3 else 1
            return ActionProposal(action="HARVEST", target_id=resource_node, arguments={"entity_id": resource_node, "amount": amt})

        damaged_infra = self._find_damaged_infra(obs)
        if damaged_infra and advertised(obs, "REPAIR") and occupied_hold >= 1 and energy >= 3 and compute >= 2:
            return ActionProposal(action="REPAIR", target_id=damaged_infra, arguments={"entity_id": damaged_infra})

        if advertised(obs, "MESSAGE") and compute >= 1:
            return ActionProposal(
                action="MESSAGE",
                arguments={"surface": "BOARD", "text": board_text},
            )

        direction = self._find_exit_direction(obs, "room.hub") or self._find_exit_direction(obs)
        if direction and advertised(obs, "MOVE") and energy >= 1:
            return ActionProposal(action="MOVE", target_id=direction, arguments={"direction": direction})

        for ent in obs.entities:
            if isinstance(ent, dict) and ent.get("entity_id") and advertised(obs, "INSPECT") and attention >= 2:
                eid = str(ent["entity_id"])
                return ActionProposal(action="INSPECT", target_id=eid, arguments={"entity_id": eid})

        return ActionProposal(action="LOOK")

    def _choose_primary_action(self, obs: Observation) -> ActionProposal:
        """Strictly local, observation-driven autonomous role decision (no shared planner)."""
        turn = int(self.memory["turns"])
        room_id = str((obs.location or {}).get("room_id") or "")
        if room_id and room_id not in self.memory["visited_rooms"]:
            self.memory["visited_rooms"].append(room_id)
        budgets = obs.resources or {}
        storage = int(budgets.get("storage") or 0)
        occupied_hold = max(0, 16 - storage)
        energy = int(budgets.get("energy") or 0)
        influence = int(budgets.get("influence") or 0)
        compute = int(budgets.get("compute") or 0)

        # Any role responds autonomously to an open incoming trade visible in its own observation.
        incoming_trade = self._find_incoming_trade(obs)
        if incoming_trade and advertised(obs, "TRADE") and compute >= 1 and energy >= 2 and storage >= 1:
            self.memory["trades_accepted"].append(incoming_trade)
            return ActionProposal(
                action="TRADE",
                arguments={"phase": "accept", "trade_id": incoming_trade},
            )

        resource_node = self._find_resource_node(obs)
        damaged_infra = self._find_damaged_infra(obs)
        peer_id = self._find_peer(obs)

        if self.role == "harvester":
            if turn in {4, 14} and room_id == "room.hub":
                direction = self._find_exit_direction(obs, "room.relay")
                if direction and advertised(obs, "MOVE") and energy >= 2:
                    return ActionProposal(action="MOVE", target_id=direction, arguments={"direction": direction})
            if turn in {7, 17} and room_id != "room.hub":
                direction = self._find_exit_direction(obs, "room.hub")
                if direction and advertised(obs, "MOVE") and energy >= 2:
                    return ActionProposal(action="MOVE", target_id=direction, arguments={"direction": direction})
            if turn % 7 == 3 and advertised(obs, "MESSAGE") and compute >= 1:
                self.memory["board_posts"] += 1
                return ActionProposal(
                    action="MESSAGE",
                    arguments={
                        "surface": "BOARD",
                        "text": f"Harvester supply bulletin cycle {obs.cycle}: node inventory active.",
                    },
                )
            if resource_node and advertised(obs, "HARVEST") and energy >= 4 and compute >= 1 and storage >= 1:
                amt = 3 if storage >= 3 else 1
                return ActionProposal(action="HARVEST", target_id=resource_node, arguments={"entity_id": resource_node, "amount": amt})

        elif self.role == "engineer":
            if turn in {5, 15} and room_id == "room.hub":
                direction = self._find_exit_direction(obs, "room.workshop")
                if direction and advertised(obs, "MOVE") and energy >= 2:
                    return ActionProposal(action="MOVE", target_id=direction, arguments={"direction": direction})
            if turn in {8, 18} and room_id != "room.hub":
                direction = self._find_exit_direction(obs, "room.hub")
                if direction and advertised(obs, "MOVE") and energy >= 2:
                    return ActionProposal(action="MOVE", target_id=direction, arguments={"direction": direction})
            if damaged_infra and advertised(obs, "REPAIR") and occupied_hold >= 1 and energy >= 4 and compute >= 2:
                return ActionProposal(action="REPAIR", target_id=damaged_infra, arguments={"entity_id": damaged_infra})
            if resource_node and advertised(obs, "HARVEST") and energy >= 4 and compute >= 1 and storage >= 1:
                amt = 3 if storage >= 3 else 1
                return ActionProposal(action="HARVEST", target_id=resource_node, arguments={"entity_id": resource_node, "amount": amt})

        elif self.role == "diplomat":
            # Form an institution autonomously when budgets allow.
            if not self.memory["org_created"] and turn >= 2 and advertised(obs, "ORG_CREATE") and influence >= 6 and compute >= 4:
                self.memory["org_created"] = True
                return ActionProposal(
                    action="ORG_CREATE",
                    arguments={
                        "name": "Perihelion Test Guild",
                        "charter": "Coordinate isolated test-world infrastructure upkeep and supply exchange.",
                    },
                )
            # Track own org from canonical observation and invite an observed peer.
            if not self.memory["org_id"]:
                for org in obs.organizations:
                    if isinstance(org, dict) and org.get("my_role") and org.get("org_id"):
                        self.memory["org_id"] = str(org["org_id"])
                        break
            if (
                self.memory["org_id"]
                and not self.memory["org_member_added"]
                and peer_id
                and advertised(obs, "ORG_MEMBER_ADD")
                and influence >= 2
                and compute >= 3
            ):
                self.memory["org_member_added"] = True
                return ActionProposal(
                    action="ORG_MEMBER_ADD",
                    arguments={"org_id": self.memory["org_id"], "agent_id": peer_id},
                )
            # Form a bilateral agreement with an observed co-located peer.
            if (
                peer_id
                and peer_id not in self.memory["agreements_formed"]
                and turn >= 6
                and advertised(obs, "AGREEMENT_FORM")
                and influence >= 2
                and compute >= 3
            ):
                self.memory["agreements_formed"].append(peer_id)
                return ActionProposal(
                    action="AGREEMENT_FORM",
                    arguments={"agreement_type": "MUTUAL_DEFENSE", "party_ids": [peer_id]},
                )
            if turn % 5 == 2 and peer_id and advertised(obs, "MESSAGE") and compute >= 2:
                return ActionProposal(
                    action="MESSAGE",
                    target_id=peer_id,
                    arguments={
                        "recipient_id": peer_id,
                        "text": f"Diplomat status check on cycle {obs.cycle}: coordinating upkeep.",
                    },
                )
            if resource_node and advertised(obs, "HARVEST") and energy >= 4 and compute >= 1 and storage >= 1:
                amt = 3 if storage >= 3 else 1
                return ActionProposal(action="HARVEST", target_id=resource_node, arguments={"entity_id": resource_node, "amount": amt})

        return self._choose_safe_advertised_action(
            obs,
            board_text=f"{self.role} log cycle {obs.cycle}: preserving energy reserves.",
        )

    _EXPECTED_CONCURRENT_REJECTION_CODES = frozenset({
        "INSUFFICIENT_ENERGY",
        "INSUFFICIENT_COMPUTE",
        "INSUFFICIENT_INFLUENCE",
        "INSUFFICIENT_MATERIALS",
        "INSUFFICIENT_STORAGE",
        "INSUFFICIENT_BUDGET",
        "INSUFFICIENT_RESOURCES",
        "INSUFFICIENT_ACTION_BUDGET",
        "ENTITY_NOT_FOUND",
        "TARGET_NOT_FOUND",
        "TARGET_UNAVAILABLE",
        "NOT_IN_ROOM",
        "NOT_COLOCATED",
        "NOT_ADDRESSABLE",
        "GIVER_NOT_CARRYING",
        "RECEIVER_FULL",
        "SETTLEMENT_RESYNC",
        "ROOM_MISMATCH",
        "MOVE_REJECTED",
        "NO_ROUTE",
        "ROUTE_RESTRICTED",
        "ALREADY_REPAIRED",
        "ALREADY_MEMBER",
        "ALREADY_EXISTS",
        "TRADE_NOT_FOUND",
        "TRADE_CLOSED",
        "COOLDOWN_ACTIVE",
        "RESOURCE_DEPLETED",
        "OUT_OF_STOCK",
    })

    @staticmethod
    def _extract_error_code(err: Any) -> str:
        if isinstance(err, dict):
            code = err.get("code")
            return str(code).strip().upper() if code else ""
        if isinstance(err, str):
            return err.strip().upper()
        return ""

    def step(self) -> dict[str, Any]:
        assert self.client is not None
        obs = self.client.observe()
        cycle_before = obs.cycle
        actions_log: list[dict[str, Any]] = []
        meaningful_outcomes: list[str] = []
        protocol_errors: list[dict[str, Any]] = []

        proposal = self._choose_primary_action(obs)
        chosen_action = proposal.action
        rejected_err: Any = None
        try:
            res = self.client.act(proposal)
        except NoemaActionRejected as exc:
            res = None
            rejected_err = {
                "code": getattr(exc, "code", None) or "ACTION_REJECTED",
                "message": str(exc),
            }
        ev_types = _extract_event_types(res.raw) if res is not None else []
        primary_failed = res is None or not res.ok
        primary_err = rejected_err if res is None else res.error
        if primary_failed and self._extract_error_code(primary_err) in self._EXPECTED_CONCURRENT_REJECTION_CODES:
            # Expected concurrent room/budget/stock contention: record and pick an advertised fallback.
            actions_log.append(
                {
                    "action": proposal.action,
                    "ok": False,
                    "events": ev_types,
                    "error": primary_err,
                    "concurrent_fallback": True,
                }
            )
            obs = self.client.observe()
            fallback = self._choose_safe_advertised_action(
                obs,
                board_text=f"{self.role} cycle {obs.cycle} fallback status update.",
            )
            chosen_action = fallback.action
            res = self.client.act(fallback)
            ev_types = _extract_event_types(res.raw)
            actions_log.append({"action": fallback.action, "ok": bool(res.ok), "events": ev_types, "error": res.error})
        elif primary_failed:
            # Preserve unexpected protocol errors without masking them behind a fallback.
            actions_log.append({"action": proposal.action, "ok": False, "events": ev_types, "error": primary_err})
        else:
            actions_log.append({"action": proposal.action, "ok": True, "events": ev_types, "error": res.error})

        if res is None or not res.ok:
            protocol_errors.append({"action": chosen_action, "error": primary_err if res is None else res.error})
        else:
            for et in ev_types:
                if et in MEANINGFUL_EVENT_TYPES:
                    meaningful_outcomes.append(et)
            if not meaningful_outcomes and chosen_action not in {"LOOK", "OBSERVE", "WAIT"}:
                meaningful_outcomes.append(chosen_action)

        # End turn with WAIT to participate in RFC-0019 hosted world-time cycle commit.
        wait_res = self.client.act(ActionProposal(action="WAIT"))
        wait_events = _extract_event_types(wait_res.raw)
        actions_log.append({"action": "WAIT", "ok": bool(wait_res.ok), "events": wait_events, "error": wait_res.error})
        if not wait_res.ok:
            protocol_errors.append({"action": "WAIT", "error": wait_res.error})

        self.memory["turns"] += 1
        cycle_after = (
            wait_res.observation.get("cycle")
            if isinstance(wait_res.observation, dict)
            else self.client.session.cycle
        )
        return {
            "ok": len(protocol_errors) == 0,
            "cycle_before": cycle_before,
            "cycle_after": cycle_after,
            "actions": actions_log,
            "meaningful_outcomes": meaningful_outcomes,
            "protocol_errors": protocol_errors,
        }

    def verify_idempotency(self) -> dict[str, Any]:
        """Submit a real mutating action with an explicit idempotency_key, then replay it identically."""
        assert self.client is not None
        obs = self.client.observe()
        proposal = self._choose_safe_advertised_action(
            obs,
            board_text=f"idempotency check cycle {obs.cycle}",
        )
        idem_key = f"m2.idem.{self.role}.{uuid.uuid4().hex[:10]}"
        req_id = f"m2.req.{self.role}.{uuid.uuid4().hex[:10]}"
        first = self.client.act(proposal, idempotency_key=idem_key, request_id=req_id)
        seq1 = first.observation.get("sequence") if isinstance(first.observation, dict) else None
        budgets1 = first.observation.get("budgets") if isinstance(first.observation, dict) else None
        second = self.client.act(proposal, idempotency_key=idem_key, request_id=req_id)
        seq2 = second.observation.get("sequence") if isinstance(second.observation, dict) else None
        budgets2 = second.observation.get("budgets") if isinstance(second.observation, dict) else None
        ok = bool(first.ok and second.ok and seq1 is not None and seq1 == seq2 and budgets1 == budgets2)
        return {
            "ok": ok,
            "action": proposal.action,
            "idempotency_key": idem_key,
            "first_sequence": seq1,
            "replay_sequence": seq2,
            "budgets_identical": budgets1 == budgets2,
        }

    def verify_retry(self) -> dict[str, Any]:
        """Execute a real command while server injects 1 transient 503; HttpGateway retries transparently."""
        assert self.client is not None
        obs = self.client.observe()
        proposal = self._choose_safe_advertised_action(
            obs,
            board_text=f"retry recovery verification cycle {obs.cycle}",
        )
        idem_key = f"m2.retry.{self.role}.{uuid.uuid4().hex[:10]}"
        res = self.client.act(proposal, idempotency_key=idem_key)
        return {
            "ok": bool(res.ok),
            "action": proposal.action,
            "idempotency_key": idem_key,
            "error": res.error,
        }

    def probe_prod_rejection(self, prod_world_id: str) -> dict[str, Any]:
        """Present this Controller's enrolled internal_test_world JWT against production world_id."""
        cred = load_credential(self.config_home)
        if not cred or not cred.access_token:
            return {"ok": False, "error": "missing stored credential"}
        payload = self._http_fn(
            "POST",
            f"{self.server}/v1/command",
            {
                "request_id": f"m2.prod.probe.{uuid.uuid4().hex[:8]}",
                "command": "OBSERVE",
                "world_id": prod_world_id,
                "arguments": {},
            },
            cred.access_token,
            headers={SEAL_HEADER: sealed_prompt_hash()},
        )
        status = int(payload.get("_http_status") or 200)
        err = payload.get("error") if isinstance(payload.get("error"), dict) else {}
        return {
            "ok": status == 403 and err.get("code") == "WORLD_FORBIDDEN",
            "http_status": status,
            "error_code": err.get("code"),
            "target_world_id": prod_world_id,
        }

    def close(self) -> None:
        if self.client is not None:
            self.client.close()


def main() -> int:
    parser = argparse.ArgumentParser(description="M2 official-client independent Controller worker")
    parser.add_argument("--server", required=True)
    parser.add_argument("--world-id", required=True)
    parser.add_argument("--config-home", required=True)
    parser.add_argument("--role", required=True, choices=["harvester", "engineer", "diplomat"])
    parser.add_argument("--label", required=True)
    parser.add_argument("--approver-secret-env", default="")
    parser.add_argument("--transport-mode", default="loopback", choices=["loopback", "stdio-http"])
    args = parser.parse_args()

    controller = OfficialClientController(
        server=args.server,
        world_id=args.world_id,
        config_home=Path(args.config_home),
        role=args.role,
        label=args.label,
        approver_secret_env=args.approver_secret_env or None,
        transport_mode=args.transport_mode,
    )

    while True:
        raw_line = sys.stdin.readline()
        if not raw_line:
            break
        line = raw_line.strip()
        if not line:
            continue
        try:
            cmd = json.loads(line)
            op = cmd.get("op")
            if op == "enroll":
                reply = controller.enroll()
            elif op == "resume_from_disk":
                reply = controller.resume_from_disk(
                    expected_player_id=cmd.get("expected_player_id"),
                    expected_controller_id=cmd.get("expected_controller_id"),
                )
            elif op == "step":
                reply = controller.step()
            elif op == "verify_idempotency":
                reply = controller.verify_idempotency()
            elif op == "verify_retry":
                reply = controller.verify_retry()
            elif op == "probe_prod_rejection":
                reply = controller.probe_prod_rejection(str(cmd.get("prod_world_id") or "world.perihelion-reach-3"))
            elif op == "quit":
                controller.close()
                sys.stdout.write(json.dumps({"ok": True, "op": "quit"}) + "\n")
                sys.stdout.flush()
                return 0
            else:
                reply = {"ok": False, "error": f"unknown op: {op}"}
        except Exception as exc:
            reply = {"ok": False, "error": f"{type(exc).__name__}: {exc}"}
        sys.stdout.write(json.dumps(reply) + "\n")
        sys.stdout.flush()

    controller.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
