"""Disposable signed Worker probe using the pinned official SDK candidate."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from urllib.parse import urlparse

from noema_client import ActionProposal, NoemaClient, PreparedHttpAction
from noema_client.config import StoredCredential, save_credential


def execute(packet):
    url = urlparse(packet["url"])
    if (
        url.scheme != "http" or url.hostname != "127.0.0.1" or url.port is None
        or url.netloc != f"127.0.0.1:{url.port}" or url.path not in ("", "/")
        or url.params or url.query or url.fragment
    ):
        raise ValueError("invalid fixture origin")
    scope = packet["scope"]
    world = scope["world_id"]
    if not world.startswith("test.hosted-canonical.fixture-commission-"):
        raise ValueError("invalid fixture world")
    config = Path(packet["config"])
    outbox = config / "move.json"
    if packet["mode"] == "initial":
        save_credential(
            StoredCredential(
                access_token=packet["token"], server=packet["url"], world_id=world,
                player_id=scope["player_id"], controller_id=scope["controller_id"],
            ),
            config,
        )
    client = NoemaClient(
        server=packet["url"], config_home=config, transport="http",
        world_id=world, admin_token=packet["admin"],
    )
    if packet["mode"] == "initial":
        observation = client.observe_readonly(require_identity=True, expected_genesis_id=scope["genesis_id"])
        routes = [
            route for route in observation.location["exits"]
            if route["to_room_id"] == packet["destination"] and route.get("exit_id")
        ]
        if len(routes) != 1:
            raise ValueError("expected one observed exact route")
        prepared = client.prepare_action(
            ActionProposal("MOVE", arguments={"exit_id": routes[0]["exit_id"]}),
            idempotency_key=packet["key"], request_id=packet["key"],
        )
        fd = os.open(outbox, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            stream.write(prepared.to_json())
            stream.flush()
            os.fsync(stream.fileno())
        directory = os.open(config, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    elif packet["mode"] == "replay":
        prepared = PreparedHttpAction.from_json(outbox.read_text(encoding="utf-8"))
    else:
        raise ValueError("invalid fixture phase")
    result = client.send_prepared_action(prepared)
    if result.request_id != packet["key"]:
        raise ValueError("prepared request identity mismatch")
    outcome = {"ok": result.ok, "request_id": result.request_id}
    if not result.ok:
        outcome["failure"] = result.failure.value if result.failure else "no_result"
    print(json.dumps(outcome))


if __name__ == "__main__":
    try:
        execute(json.load(sys.stdin))
    except Exception as error:
        print(type(error).__name__, file=sys.stderr)
        sys.exit(1)
