"""Private Controller custody for the disposable three-order Artificer trial."""

from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import sqlite3
import stat

from noema_orin.scope import PersistenceScope


_WORLD = re.compile(r"test\.hosted-canonical\.receipt-[0-9a-f]{10}")
_ID = re.compile(r"[a-zA-Z0-9_.:-]{1,128}")
_APPLICATION_ID = 0x4E4F4354
_SCHEMA = """CREATE TABLE custody (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    scope TEXT NOT NULL,
    next_index INTEGER NOT NULL CHECK (next_index BETWEEN 1 AND 4),
    contract_id TEXT,
    org_id TEXT,
    envelope TEXT,
    CHECK ((contract_id IS NULL AND org_id IS NULL AND envelope IS NULL)
        OR (next_index < 4 AND contract_id IS NOT NULL AND org_id IS NOT NULL AND envelope IS NOT NULL))
)"""


def _identifier(value, prefix):
    return isinstance(value, str) and value.startswith(prefix) and len(value) > len(prefix) and _ID.fullmatch(value)


def _scope_key(scope):
    if (type(scope) is not PersistenceScope or not _WORLD.fullmatch(scope.world_id)
            or scope.genesis_id != "fixture.genesis.artificer-d" or scope.profile != "hosted"
            or scope.protocol != "agent-protocol/v1" or not _identifier(scope.controller_id, "ctrl.")
            or not _identifier(scope.player_id, "player.")):
        raise ValueError("invalid Artificer custody scope")
    return json.dumps([scope.world_id, scope.genesis_id, scope.profile, scope.protocol,
                       scope.controller_id, scope.player_id], separators=(",", ":"))


def _index(index):
    if type(index) is not int or not 1 <= index <= 3:
        raise ValueError("invalid Artificer order index")


def _craft_wire(index, scope, envelope):
    key = f"trial.order.{index}.craft"
    if type(envelope) is not dict or set(envelope) != {
        "request_id", "idempotency_key", "command", "arguments", "client_action_sequence", "client", "world_id",
    }:
        raise ValueError("invalid Artificer craft envelope fields")
    if (envelope["command"] != "COMMIT" or envelope["request_id"] != key
            or envelope["idempotency_key"] != key or envelope["world_id"] != scope.world_id
            or type(envelope["arguments"]) is not dict or envelope["arguments"] != {
                "operation": "CRAFT", "recipe_id": "power_cell", "grade": "SOUND",
            }):
        raise ValueError("invalid Artificer craft envelope")
    sequence = envelope["client_action_sequence"]
    client = envelope["client"]
    if (type(sequence) is not int or not 1 <= sequence <= 2**53 - 1 or type(client) is not dict
            or type(client.get("client_action_sequence")) is not int or client != {
                "type": "agent", "runtime": "noema-client", "client_version": "0.3.7",
                "client_action_sequence": sequence,
            }):
        raise ValueError("invalid Artificer SDK metadata")
    # Match the bridge's json.dumps call, including dict insertion order.
    return json.dumps(envelope)


def _private_regular(info):
    return (stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid()
            and info.st_nlink == 1 and info.st_mode & 0o077 == 0)


def _private_file(path):
    if not path.is_absolute() or ".." in path.parts or path == path.parent:
        raise ValueError("Artificer custody path must be absolute")
    for directory in path.parents:
        info = directory.lstat()
        if not stat.S_ISDIR(info.st_mode):
            raise ValueError("unsafe Artificer custody directory")
        if info.st_mode & 0o022 and not info.st_mode & stat.S_ISVTX:
            raise ValueError("unsafe writable Artificer custody ancestor")
    parent = path.parent.lstat()
    if parent.st_uid != os.getuid() or parent.st_mode & 0o077:
        raise ValueError("Artificer custody directory must be private")
    for suffix in ("-journal", "-wal", "-shm"):
        sidecar = path.with_name(path.name + suffix)
        try:
            if not _private_regular(sidecar.lstat()):
                raise ValueError("unsafe Artificer custody sidecar")
        except FileNotFoundError:
            pass
    try:
        existing = path.lstat()
    except FileNotFoundError:
        existing = None
    if existing is not None and not _private_regular(existing):
        raise ValueError("unsafe Artificer custody file")
    descriptor = os.open(path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    try:
        if not _private_regular(os.fstat(descriptor)):
            raise ValueError("unsafe Artificer custody file")
    finally:
        os.close(descriptor)


class OrderCustody:
    """Keep one exact craft pending until its verified order completes."""

    def __init__(self, path, scope):
        self.path = Path(path)
        self.scope = scope
        self._scope_key = _scope_key(scope)
        self._db = None

    def __enter__(self):
        if self._db is not None:
            raise ValueError("Artificer custody is already open")
        _private_file(self.path)
        self._db = sqlite3.connect(self.path, timeout=5, isolation_level=None)
        try:
            self._db.execute("PRAGMA synchronous=FULL")
            with self._transaction():
                app_id, = self._db.execute("PRAGMA application_id").fetchone()
                version, = self._db.execute("PRAGMA user_version").fetchone()
                schema = self._db.execute("SELECT name, sql FROM sqlite_schema ORDER BY name").fetchall()
                if (app_id, version, schema) == (0, 0, []):
                    self._db.execute(_SCHEMA)
                    self._db.execute(f"PRAGMA application_id={_APPLICATION_ID}")
                    self._db.execute("PRAGMA user_version=1")
                    self._db.execute("INSERT INTO custody VALUES (1, ?, 1, NULL, NULL, NULL)", (self._scope_key,))
                elif (app_id, version, schema) != (_APPLICATION_ID, 1, [("custody", _SCHEMA)]):
                    raise ValueError("invalid Artificer custody schema")
                self._db.execute("PRAGMA max_page_count=16")
                self._active_row()
        except BaseException:
            self.__exit__(None, None, None)
            raise
        return self

    def __exit__(self, *_):
        if self._db is not None:
            self._db.close()
            self._db = None

    @contextmanager
    def _transaction(self):
        if self._db is None:
            raise ValueError("Artificer custody is closed")
        self._db.execute("BEGIN IMMEDIATE")
        try:
            yield
            self._db.execute("COMMIT")
        except BaseException:
            if self._db.in_transaction:
                self._db.execute("ROLLBACK")
            raise

    def _active_row(self, index=None):
        row = self._db.execute(
            "SELECT scope, next_index, contract_id, org_id, envelope FROM custody WHERE singleton=1"
        ).fetchone()
        if row is None or row[0] != self._scope_key:
            raise ValueError("Artificer custody scope conflict")
        if index is not None and row[1] != index:
            raise ValueError("Artificer order index is not active")
        return row[2:]

    def remember_craft(self, index, contract_id, org_id, envelope):
        _index(index)
        if not _identifier(contract_id, "contract.") or not _identifier(org_id, "org."):
            raise ValueError("invalid Artificer order identity")
        wire = _craft_wire(index, self.scope, envelope)
        with self._transaction():
            if self._active_row(index)[2] is not None:
                raise ValueError("Artificer craft already pending")
            self._db.execute(
                "UPDATE custody SET contract_id=?, org_id=?, envelope=? WHERE singleton=1",
                (contract_id, org_id, wire),
            )

    def pending_craft(self, index):
        _index(index)
        with self._transaction():
            contract_id, org_id, wire = self._active_row(index)
            if wire is None:
                return None
            envelope = json.loads(wire)
            if (not _identifier(contract_id, "contract.") or not _identifier(org_id, "org.")
                    or _craft_wire(index, self.scope, envelope) != wire):
                raise ValueError("invalid stored Artificer craft")
            return {"contract_id": contract_id, "org_id": org_id, "envelope": envelope}

    def complete(self, index):
        _index(index)
        with self._transaction():
            if self._active_row(index)[2] is None:
                raise ValueError("Artificer craft is not pending")
            self._db.execute(
                "UPDATE custody SET next_index=next_index+1, contract_id=NULL, org_id=NULL, envelope=NULL "
                "WHERE singleton=1"
            )
