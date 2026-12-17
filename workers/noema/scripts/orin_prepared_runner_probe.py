"""Run a paced prepared-action Controller against the disposable hosted fixture."""

from http.client import HTTPConnection
import json
import os
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory
from threading import Event
from urllib.parse import urlsplit

from noema_client import ActionProposal, NoemaClient
from noema_client.config import StoredCredential, save_credential
from noema_client.policy import ClientPolicy
from noema_orin.orin_adapter import OrinAdapter
from noema_orin.players import PacedAdapter
from noema_orin.prepared_play import prepared_play_journal
from noema_orin.scope import PersistenceScope

from orin_institution_probe import DISCOVERY_PATH, FIXTURE_ADMIN, ISOLATED_PATH, LIMIT


class FixtureRejected(ValueError):
    pass


def check(condition, code):
    if not condition:
        raise FixtureRejected(code)


class SignedRunnerFixture:
    def __init__(self, packet):
        self.origin = urlsplit(packet["url"])
        check(self.origin.scheme == "http" and self.origin.hostname == "127.0.0.1"
              and self.origin.port is not None and self.origin.netloc == f"127.0.0.1:{self.origin.port}"
              and self.origin.path in ("", "/") and not (self.origin.query or self.origin.fragment), "UNSAFE_ORIGIN")
        self.scope = PersistenceScope(**packet["scope"])
        check(re.fullmatch(r"test\.hosted-canonical\.receipt-[a-f0-9]{10}", self.scope.world_id)
              and self.scope.genesis_id in ("fixture.genesis.artificer-d", "fixture.genesis.artificer-successor"), "UNSAFE_SCOPE")
        self.token, self.seal, self.mode = (packet[key] for key in ("token", "seal", "mode"))
        check(isinstance(self.token, str) and 0 < len(self.token) <= 4096
              and re.fullmatch(r"sha256:[a-f0-9]{64}", self.seal), "INVALID_AUTH_INPUT")
        check(self.mode in ("prepare_craft", "interrupt_craft", "recover", "deliver"), "INVALID_MODE")
        self.root = Path(packet["journal_root"])
        check(self.root.is_absolute() and self.root.is_dir() and not self.root.is_symlink(), "INVALID_JOURNAL_ROOT")
        self.contract = packet["contract"]
        check(re.fullmatch(r"contract\.[a-f0-9]{8}", self.contract), "INVALID_CONTRACT")
        self.trace = []

    def exchange(self, method, path, payload=None, authorization=None):
        headers = {"Accept": "application/json"}
        encoded = None
        if payload is not None:
            encoded = json.dumps(payload).encode()
            check(len(encoded) <= 16_384, "REQUEST_SIZE")
            headers["Content-Type"] = "application/json"
        if authorization is not None:
            headers["Authorization"] = "Bearer " + authorization
            headers["X-Noema-Seal"] = self.seal
        connection = HTTPConnection("127.0.0.1", self.origin.port, timeout=5)
        try:
            connection.request(method, path, encoded, headers)
            response = connection.getresponse()
            raw = response.read(LIMIT + 1)
            check(len(raw) <= LIMIT and not 300 <= response.status < 400, "UNSAFE_RESPONSE")
            value = json.loads(raw)
            check(isinstance(value, dict), "INVALID_RESPONSE")
            return response.status, response.getheader("Cache-Control"), value
        finally:
            connection.close()

    def http(self, method, url, body, token, *, headers=None):
        target = urlsplit(url)
        check(target.scheme == "http" and target.netloc == self.origin.netloc
              and not (target.query or target.fragment), "REQUEST_ESCAPED_FIXTURE")
        if method == "GET":
            check(target.path == DISCOVERY_PATH and body is None and token is None, "INVALID_DISCOVERY")
            self.trace.append("DISCOVERY")
            status, _, response = self.exchange(method, target.path)
            check(status == 200, "DISCOVERY_FAILED")
            return response
        check(method == "POST" and target.path == ISOLATED_PATH and token == self.token
              and isinstance(body, dict) and body.get("world_id") == self.scope.world_id
              and {key.lower(): value for key, value in (headers or {}).items()}.get("x-noema-admin-token")
              == FIXTURE_ADMIN, "INVALID_COMMAND_ADMISSION")
        if body.get("command") == "OBSERVE":
            check(body.get("arguments") == {"observation_schema": "noema.hosted-observation/1"}, "OBSERVATION_SCHEMA")
            self.trace.append("OBSERVE")
        else:
            expected = {"operation": "CRAFT", "recipe_id": "power_cell", "grade": "SOUND"} if self.mode != "deliver" else {
                "operation": "CONTRACT_FULFILL", "contract_id": self.contract,
            }
            check(self.mode != "recover" and body.get("command") == "COMMIT" and body.get("arguments") == expected
                  and re.fullmatch(r"req\.[a-f0-9]{32}", body.get("request_id", ""))
                  and body.get("idempotency_key") == body["request_id"]
                  and self.trace.count("COMMIT") == 0, "UNEXPECTED_MUTATION")
            path = self.scope.private_path(self.root) / "outcome-journal.json"
            row = json.loads(path.read_text())["pending"][-1]
            check(json.loads(row["prepared_action"])["envelope"] == body, "WIRE_NOT_DURABLE")
            if self.mode == "prepare_craft":
                check(self.trace == ["DISCOVERY", "OBSERVE"], "UNEXPECTED_PREPARE_ACTIVITY")
                os._exit(74)
            self.trace.append("COMMIT")
        # The isolated SDK's local admission header stays in the fixture adapter.
        # The real Worker receives only the signed Controller request for its pinned default world.
        status, _, response = self.exchange(method, "/v1/command", body, token)
        if status >= 400:
            response["_http_status"] = status
        if self.mode == "interrupt_craft" and body.get("command") == "COMMIT":
            check(status == 200 and response.get("ok") is True and response.get("settled") is True
                  and response.get("request_id") == body["request_id"], "CRAFT_NOT_COMMITTED")
            os._exit(73)
        return response

    def lookup(self, scope, envelope):
        check(scope == self.scope, "LOOKUP_SCOPE")
        self.trace.append("LOOKUP")
        status, cache, response = self.exchange("POST", "/__verify/scoped-receipt", {
            "world_id": scope.world_id, "genesis_id": scope.genesis_id, "envelope": envelope,
        }, self.token)
        check(status == 200 and cache == "private, no-store", "LOOKUP_PRIVACY")
        return response


class OrderAdapter(OrinAdapter):
    def __init__(self, fixture):
        super().__init__(base_url="http://127.0.0.1:1", model="fixture", brief="A workshop artisan")
        self.fixture = fixture

    def decide(self, context):
        self.fixture_proposal = self._select_signed_order_action(context)
        return super().decide(context)

    def _plan(self, context, options):
        return self.fixture_proposal

    def _select_signed_order_action(self, context):
        current = context["canonical"]
        contract = self.fixture.contract
        orders = [row for row in current.get("open_contracts", []) if row.get("contract_id") == contract]
        check(len(orders) == 1 and orders[0].get("target_item_archetype") == "power_cell"
              and orders[0].get("kind") == "CRAFT_ITEM" and orders[0].get("room_id") == "room.anchor",
              "NO_LIVE_POWER_ORDER")
        offers = current.get("affordances", [])
        if self.fixture.mode in ("interrupt_craft", "prepare_craft"):
            matches = [offer for offer in offers if offer.get("operation") == "CRAFT"
                       and offer.get("recipe_id") == "power_cell" and offer.get("available") is True]
            check(len(matches) == 1 and matches[0].get("requires") == {"energy": 4, "compute": 1}, "NO_CRAFT_OFFER")
            return ActionProposal("CRAFT", arguments={"recipe_id": "power_cell", "grade": "SOUND"})
        matches = [offer for offer in offers if offer.get("operation") == "CONTRACT_FULFILL"
                   and offer.get("target_id") == contract and offer.get("available") is True]
        check(len(matches) == 1 and matches[0].get("org_id") == orders[0].get("org_id"), "NO_FULFILLMENT_OFFER")
        return ActionProposal("CONTRACT_FULFILL", arguments={"contract_id": contract})


def run(packet):
    fixture = SignedRunnerFixture(packet)
    for name in ("NOEMA_TOKEN", "NOEMA_WORLD_ID", "NOEMA_CONFIG_DIR", "NOEMA_ADMIN_TOKEN", "NOEMA_SERVER"):
        os.environ.pop(name, None)
    with TemporaryDirectory(prefix="prepared-runner-test-") as directory:
        config = Path(directory)
        scope = fixture.scope
        save_credential(StoredCredential(
            access_token=fixture.token, server=packet["url"], world_id=scope.world_id,
            player_id=scope.player_id, controller_id=scope.controller_id,
        ), config)
        client = NoemaClient(server=packet["url"], config_home=config, world_id=scope.world_id,
                             transport="http", admin_token=FIXTURE_ADMIN, http=fixture.http,
                             policy=ClientPolicy(allowed_actions=["CRAFT", "CONTRACT_FULFILL"]))
        paced = PacedAdapter(OrderAdapter(fixture), Event())
        with prepared_play_journal(client, fixture.root, scope, paced, fixture.lookup) as hooks:
            if fixture.mode == "recover":
                check(fixture.trace == ["DISCOVERY", "OBSERVE", "LOOKUP"], "NON_READ_ONLY_RECOVERY")
                check(not hooks.journal.prepared_pending and len(hooks.journal.recovered_receipts) == 1,
                      "ORIGINAL_ATTEMPT_NOT_RESOLVED")
                return {"trace": fixture.trace, "receipt": hooks.journal.recovered_receipts[0]}
            report = client.play(enter=False, adapter=paced, max_actions=1, cooldown=0, prepared_journal=hooks)
            if not report.succeeded and isinstance(report.detail, str) and re.fullmatch(r"[A-Z_]{1,40}", report.detail):
                raise FixtureRejected("RUNNER_" + report.detail)
            if fixture.mode in ("interrupt_craft", "prepare_craft"):
                raise FixtureRejected("EXPECTED_PROCESS_EXIT")
            check(report.succeeded == 1 and report.attempted == 1 and len(hooks.journal.rows) == 1
                  and not hooks.journal.prepared_pending, "RUNNER_DELIVERY_NOT_SETTLED")
            check(fixture.trace == ["DISCOVERY", "OBSERVE", "COMMIT", "OBSERVE", "LOOKUP"], "DELIVERY_WIRE_ORDER")
            return {"trace": fixture.trace, "attempt": hooks.journal.rows[0]["id"], "key": report[0].result.request_id}


if __name__ == "__main__":
    try:
        from contextlib import redirect_stdout
        from io import StringIO

        raw = sys.stdin.buffer.read(LIMIT + 1)
        check(len(raw) <= LIMIT, "PACKET_TOO_LARGE")
        packet = json.loads(raw)
        check(isinstance(packet, dict) and set(packet) ==
              {"url", "scope", "token", "seal", "journal_root", "mode", "contract"}, "INVALID_PACKET")
        with redirect_stdout(StringIO()):
            result = run(packet)
        print(json.dumps(result))
    except FixtureRejected as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
    except Exception as error:
        code = str(getattr(error, "code", type(error).__name__))
        print(code if re.fullmatch(r"[A-Za-z_]{1,60}", code) else "FIXTURE_RUNNER_FAILED", file=sys.stderr)
        sys.exit(1)
