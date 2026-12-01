"""Native PostgreSQL settlement integration tests on a fresh, disposable cluster.

Run with NOEMA_TEST_PG_DSN pointing to a local throwaway superuser connection.
Requires psycopg and pgcrypto. The script creates test roles in this cluster.
"""

import concurrent.futures
import hashlib
import json
import os
import threading
import time
import unittest
from pathlib import Path
from uuid import uuid4

import psycopg
from psycopg import conninfo, sql
from psycopg.types.json import Jsonb


DSN = os.environ.get("NOEMA_TEST_PG_DSN")
LEGACY_COMMIT = "noema_commit_canonical_settlement"
COMMAND_COMMIT = "noema_commit_command_settlement"
LOOKUP = "noema_get_command_settlement"


def digest(text):
    return "sha256:" + hashlib.sha256(text.encode()).hexdigest()


def commit_args(world, slot, rev, candidate="move", previous=None):
    event_id = f"evt.{world}.{slot}"
    state = {"world_id": world, "sequence": slot, "cycle": 0, "candidate": candidate}
    text = json.dumps(state, separators=(",", ":"), sort_keys=True)
    event = {
        "event_id": event_id,
        "event_type": "ACTION_TEST",
        "sequence": slot,
        "cycle": 0,
        "player_id": "player.fixture",
        "payload": {"candidate": candidate},
        "digest": digest(text),
        "previous_digest": previous,
    }
    return (
        f"settlement.{event_id}", world, rev, "fixture.1", None, "ACTIVE", "HEALTHY",
        Jsonb(state), text, digest(text), Jsonb([event]), rev == 0,
    )


def command_args(legacy, key, verb="MOVE", actor="player.fixture", outcome=None):
    if outcome is None:
        outcome = {"ok": True, "request_id": "original", "observation": {"cost": 1}, "events": []}
    return (*legacy[:-1], actor, key, digest(verb), Jsonb(outcome), legacy[-1])


def rpc(conn, name, args):
    call = sql.SQL("SELECT {}({})").format(sql.Identifier(name), sql.SQL(", ").join([sql.Placeholder()] * len(args)))
    return conn.execute(call, args).fetchone()[0]


class CommandSettlement(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not DSN:
            raise RuntimeError("NOEMA_TEST_PG_DSN must identify a disposable local PostgreSQL cluster")
        cls.admin = psycopg.connect(DSN, autocommit=True)
        cls.addClassCleanup(cls.admin.close)
        role_names = ("anon", "authenticated", "service_role")
        for role in role_names:
            if not cls.admin.execute("SELECT 1 FROM pg_roles WHERE rolname=%s", (role,)).fetchone():
                cls.admin.execute(sql.SQL("CREATE ROLE {}").format(sql.Identifier(role)))
        name = f"noema_receipts_{uuid4().hex}"
        database = sql.Identifier(name)
        cls.admin.execute(sql.SQL("CREATE DATABASE {}").format(database))
        cls.addClassCleanup(cls.admin.execute, sql.SQL("DROP DATABASE {} WITH (FORCE)").format(database))
        cls.dsn = conninfo.make_conninfo(DSN, dbname=name)
        migrations = Path(__file__).resolve().parents[1] / "migrations"
        with cls.connect() as conn:
            conn.execute("CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions")
            for migration in sorted(migrations.glob("*.sql")):
                if migration.name.endswith("_noema_command_settlement.sql"):
                    rpc(conn, LEGACY_COMMIT, commit_args("historical", 0, 0))
                with conn.transaction():
                    conn.execute(migration.read_text())

    @classmethod
    def connect(cls, service=False):
        conn = psycopg.connect(cls.dsn, autocommit=True)
        if service:
            conn.execute("SET ROLE service_role")
        return conn

    def test_exact_lookup_replay_intent_and_scope(self):
        first_legacy = commit_args("receipt", 0, 0)
        args = command_args(first_legacy, "retry-key")
        scope = ("receipt", "player.fixture", "retry-key", digest("MOVE"))
        with self.connect(service=True) as conn:
            self.assertIsNone(rpc(conn, LOOKUP, scope))
            first = rpc(conn, COMMAND_COMMIT, args)
            self.assertEqual(first, {"ok": True, "idempotent": False, "revision": 1, "sequence": 0})
            newer = command_args(commit_args("receipt", 1, 1, previous=first_legacy[9]), "newer")
            self.assertEqual(rpc(conn, COMMAND_COMMIT, newer)["revision"], 2)

        with self.connect(service=True) as conn:
            expected = {**first, "idempotent": True, "outcome": args[-2].obj}
            replacement = command_args(first_legacy, "retry-key", outcome={"ok": True, "request_id": "retried"})
            self.assertEqual(rpc(conn, LOOKUP, scope), expected)
            self.assertEqual(rpc(conn, COMMAND_COMMIT, replacement), expected)
            self.assertIsNone(rpc(conn, LOOKUP, ("other-world", *scope[1:])))
            self.assertIsNone(rpc(conn, LOOKUP, (scope[0], "player.other", *scope[2:])))
            with self.assertRaisesRegex(psycopg.Error, "IDEMPOTENCY_CONFLICT"):
                rpc(conn, LOOKUP, (*scope[:-1], digest("WAIT")))
            with self.assertRaisesRegex(psycopg.Error, "IDEMPOTENCY_CONFLICT"):
                rpc(conn, COMMAND_COMMIT, command_args(first_legacy, "retry-key", "WAIT"))
        with self.connect() as conn:
            self.assertEqual(conn.execute("SELECT revision FROM noema_world_heads WHERE world_id='receipt'").fetchone(), (2,))

    def assert_waiting(self, backend_pid, monitor):
        deadline = time.monotonic() + 4
        while time.monotonic() < deadline:
            wait = monitor.execute("SELECT wait_event_type FROM pg_stat_activity WHERE pid=%s", (backend_pid,)).fetchone()
            if wait == ("Lock",):
                return
            time.sleep(.01)
        self.fail("second transaction did not wait for the first")

    def test_overlapping_exact_retry_and_legacy_same_slot_conflict(self):
        for mode, world in [(COMMAND_COMMIT, "overlapping"), (LEGACY_COMMIT, "legacy-slot")]:
            with self.subTest(mode=mode), self.connect(service=True) as primary, self.connect(service=True) as rival, self.connect() as monitor:
                first = commit_args(world, 0, 0)
                if mode == COMMAND_COMMIT:
                    first = command_args(first, "duplicate")
                    second = first
                else:
                    second = commit_args(world, 0, 0, "other")
                with concurrent.futures.ThreadPoolExecutor() as workers:
                    with primary.transaction():
                        original = rpc(primary, mode, first)
                        pending = workers.submit(rpc, rival, mode, second)
                        self.assert_waiting(rival.info.backend_pid, monitor)
                        self.assertEqual(monitor.execute("SELECT count(*) FROM noema_world_heads WHERE world_id=%s", (world,)).fetchone(), (0,))
                    if mode == COMMAND_COMMIT:
                        self.assertEqual(pending.result(timeout=4), {**original, "idempotent": True, "outcome": first[-2].obj})
                    else:
                        # A lost race on the same world keeps #989's contention code
                        # (Worker resyncs and stays ACTIVE), not SETTLEMENT_CONFLICT.
                        with self.assertRaisesRegex(psycopg.Error, "DUPLICATE_EVENT_CONFLICT"):
                            pending.result(timeout=4)
                        self.assertEqual(rpc(rival, mode, first), {**original, "idempotent": True})
                self.assertEqual(monitor.execute("SELECT state_json->>'candidate' FROM noema_world_heads WHERE world_id=%s", (world,)).fetchone(), ("move",))

    def test_outcome_insert_failure_rolls_back_all_three_canonical_writes(self):
        args = command_args(commit_args("fault", 0, 0), "fault-key")
        with self.connect() as conn:
            conn.execute("""
                CREATE FUNCTION receipt_fixture_fault() RETURNS TRIGGER LANGUAGE plpgsql AS
                $$ BEGIN RAISE EXCEPTION 'RECEIPT_FIXTURE_FAULT'; END $$;
                CREATE TRIGGER receipt_fixture_fault BEFORE INSERT ON noema_command_settlements
                FOR EACH ROW WHEN (NEW.world_id = 'fault') EXECUTE FUNCTION receipt_fixture_fault();
            """)
            try:
                with self.connect(service=True) as service:
                    with self.assertRaisesRegex(psycopg.Error, "RECEIPT_FIXTURE_FAULT"):
                        rpc(service, COMMAND_COMMIT, args)
                for table in ("noema_world_heads", "noema_settled_events", "noema_canonical_settlements", "noema_command_settlements"):
                    statement = sql.SQL("SELECT count(*) FROM {} WHERE world_id='fault'").format(sql.Identifier(table))
                    self.assertEqual(conn.execute(statement).fetchone(), (0,))
            finally:
                conn.execute("DROP TRIGGER receipt_fixture_fault ON noema_command_settlements; DROP FUNCTION receipt_fixture_fault()")
        with self.connect(service=True) as conn:
            self.assertTrue(rpc(conn, COMMAND_COMMIT, args)["ok"])

    def test_independent_keys_by_world_and_actor(self):
        first = commit_args("scoped", 0, 0)
        second = commit_args("scoped", 1, 1, previous=first[9])
        other_world = commit_args("scoped-other", 0, 0)
        with self.connect(service=True) as conn:
            for candidate, actor, revision in [
                (first, "player.fixture", 1),
                (second, "player.other", 2),
                (other_world, "player.fixture", 1),
            ]:
                ack = rpc(conn, COMMAND_COMMIT, command_args(candidate, "same-key", actor=actor))
                self.assertFalse(ack["idempotent"])
                self.assertEqual(ack["revision"], revision)

    def test_historical_receipt_fails_closed(self):
        # A different request for a pre-migration settlement is refused by #989's body.
        with self.connect(service=True) as conn:
            with self.assertRaisesRegex(psycopg.Error, "DUPLICATE_EVENT_CONFLICT"):
                rpc(conn, LEGACY_COMMIT, commit_args("historical", 0, 0, "other"))
            with self.assertRaisesRegex(psycopg.Error, "SETTLEMENT_CONFLICT"):
                rpc(conn, COMMAND_COMMIT, command_args(commit_args("historical", 0, 0), "historical-key"))

    def test_historical_exact_replay_is_idempotent(self):
        # Pre-migration rows have no fingerprint; #989 verifies them against the ledger.
        with self.connect(service=True) as conn:
            self.assertEqual(rpc(conn, LEGACY_COMMIT, commit_args("historical", 0, 0)),
                             {"ok": True, "idempotent": True, "revision": 1, "sequence": 0})
        with self.connect() as conn:
            self.assertIsNone(conn.execute(
                "SELECT request_fingerprint FROM noema_canonical_settlements WHERE world_id='historical'").fetchone()[0])

    def test_settlement_id_of_another_world_is_a_conflict(self):
        owned = commit_args("owner-world", 0, 0)
        foreign = list(commit_args("foreign-world", 0, 0))
        foreign[0] = owned[0]
        with self.connect(service=True) as conn:
            self.assertFalse(rpc(conn, LEGACY_COMMIT, owned)["idempotent"])
            with self.assertRaisesRegex(psycopg.Error, "SETTLEMENT_CONFLICT"):
                rpc(conn, LEGACY_COMMIT, tuple(foreign))
            self.assertTrue(rpc(conn, LEGACY_COMMIT, owned)["idempotent"])

    def test_role_permissions(self):
        with self.connect(service=True) as service:
            with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                service.execute("SELECT * FROM noema_command_settlements")
            with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                rpc(service, LEGACY_COMMIT + "_internal", commit_args("blocked", 0, 0))
        for role in ("anon", "authenticated"):
            with self.subTest(role=role), self.connect() as conn:
                conn.execute(sql.SQL("SET ROLE {}").format(sql.Identifier(role)))
                with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                    rpc(conn, LOOKUP, ("blocked", "actor", "key", digest("MOVE")))
                with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                    rpc(conn, COMMAND_COMMIT, command_args(commit_args("blocked", 0, 0), "key"))

    def test_migration_gives_up_quickly_behind_a_held_lock_and_retries_cleanly(self):
        name = f"noema_receipts_lock_{uuid4().hex}"
        database = sql.Identifier(name)
        self.admin.execute(sql.SQL("CREATE DATABASE {}").format(database))
        self.addCleanup(self.admin.execute, sql.SQL("DROP DATABASE {} WITH (FORCE)").format(database))
        dsn = conninfo.make_conninfo(DSN, dbname=name)
        migrations = sorted((Path(__file__).resolve().parents[1] / "migrations").glob("*.sql"))
        receipt = next(m for m in migrations if m.name.endswith("_noema_command_settlement.sql"))
        with psycopg.connect(dsn, autocommit=True) as setup:
            setup.execute("CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions")
            for migration in migrations:
                if migration == receipt:
                    break
                with setup.transaction():
                    setup.execute(migration.read_text())

        def schema_state(conn):
            return conn.execute(
                "SELECT"
                " EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='noema_canonical_settlements'"
                "   AND column_name='request_fingerprint'),"
                " to_regclass('public.noema_command_settlements') IS NOT NULL,"
                " to_regprocedure('public.noema_commit_canonical_settlement_internal("
                "TEXT,TEXT,BIGINT,TEXT,TEXT,TEXT,TEXT,JSONB,TEXT,TEXT,JSONB,BOOLEAN)') IS NOT NULL"
            ).fetchone()

        holder = psycopg.connect(dsn)
        self.addCleanup(holder.close)
        # An in-flight settlement holds ROW EXCLUSIVE, which conflicts with ADD COLUMN.
        holder.execute("LOCK TABLE public.noema_canonical_settlements IN ROW EXCLUSIVE MODE")
        watchdog = concurrent.futures.ThreadPoolExecutor(max_workers=1)
        self.addCleanup(watchdog.shutdown, wait=True)
        # Without a lock_timeout the migration would wait forever; release after 15s so a regression fails, not hangs.
        stop_holding = threading.Event()
        released = watchdog.submit(lambda: (stop_holding.wait(15), holder.rollback()))
        with psycopg.connect(dsn, autocommit=True) as conn:
            started = time.monotonic()
            with self.assertRaises(psycopg.errors.LockNotAvailable):
                with conn.transaction():
                    conn.execute(receipt.read_text())
            self.assertLess(time.monotonic() - started, 10)
            self.assertEqual(schema_state(conn), (False, False, False))
            self.assertEqual(conn.execute("SHOW lock_timeout").fetchone(), ("0",))
            stop_holding.set()
            released.result()
            with conn.transaction():
                conn.execute(receipt.read_text())
            self.assertEqual(schema_state(conn), (True, True, True))
            self.assertEqual(conn.execute("SHOW lock_timeout").fetchone(), ("0",))
            self.assertEqual(conn.execute("SHOW statement_timeout").fetchone(), ("0",))


if __name__ == "__main__":
    unittest.main(verbosity=2)
