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


def checkpoint_args(command, is_checkpoint=None, delta_patch=None):
    """Extend 16 positional command args with p_force_checkpoint, p_is_checkpoint, p_delta_patch, p_peer_receipts."""
    args = list(command)
    if is_checkpoint is False:
        args[7] = None  # p_state_json
        args[8] = None  # p_canonical_state_json
    return (*args, False, is_checkpoint, None if delta_patch is None else Jsonb(delta_patch), Jsonb([]))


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
                if migration.name.endswith("_noema_delta_checkpoint_settlement.sql"):
                    # A world that predates the checkpoint table (no checkpoint row).
                    rpc(conn, LEGACY_COMMIT, commit_args("pre-checkpoint", 0, 0))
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

    def test_supply_fill_receipt_survives_later_head_and_reconnect(self):
        world = "test.hosted-canonical.receipt-supply"
        genesis = "genesis.fixture.supply"
        buyer = "player.fixture-buyer"
        stall = "entity.fixture-stall"
        key = "fixture.supply.fill"
        trade = "fill.listing.fixture.1"
        intent = '{"command":"TRADE","arguments":{"phase":"fulfill","listing_id":"listing.fixture"}}'

        bootstrap = list(commit_args(world, 0, 0, "supply fixture"))
        bootstrap[4] = genesis
        purchase_state = {
            "world_id": world,
            "sequence": 3,
            "cycle": 0,
            "players": {
                buyer: {
                    "budgets": {"energy": 9},
                    "material_lots": [{"material": "SILICA_CELL", "grade": "SOUND", "amount": 1}],
                },
            },
            "stalls": {stall: {"resources": {"energy": 1}}},
        }
        purchase_events = []
        previous = bootstrap[9]
        for sequence, (event_type, payload) in enumerate((
            ("RESOURCE_TRANSFER", {"from_id": buyer, "to_id": stall, "resource": "energy", "amount": 1}),
            ("RESOURCE_TRANSFER", {"from_id": stall, "to_id": buyer, "resource": "storage", "amount": 1}),
            ("TRADE_ACCEPTED", {"accepted_by": buyer}),
        ), 1):
            event_id = f"evt.{world}.{sequence}"
            event_digest = digest(event_id)
            purchase_events.append({
                "event_id": event_id, "event_type": event_type, "sequence": sequence, "cycle": 0,
                "player_id": buyer, "payload": {**payload, "trade_id": trade},
                "digest": event_digest, "previous_digest": previous,
            })
            previous = event_digest

        def settlement(name, state, revision, events):
            text = json.dumps(state, separators=(",", ":"), sort_keys=True)
            return (name, world, revision, "fixture.1", genesis, "ACTIVE", "HEALTHY",
                    Jsonb(state), text, digest(text), Jsonb(events), False)

        outcome = {
            "ok": True, "settled": True, "request_id": "fixture.supply.original",
            "observation": {"sequence": 3, **purchase_state["players"][buyer]},
            "events": purchase_events,
        }
        fill = command_args(
            settlement("settlement.fixture.supply.fill", purchase_state, 1, purchase_events),
            key, intent, buyer, outcome,
        )
        later_state = {**purchase_state, "sequence": 4, "cycle": 1, "candidate": "later-world-event"}
        later_event = {
            "event_id": f"evt.{world}.4", "event_type": "CYCLE_ADVANCED", "sequence": 4, "cycle": 1,
            "player_id": "player.system-tempo", "payload": {"cycle": 1},
            "digest": digest(f"evt.{world}.4"), "previous_digest": previous,
        }

        with self.connect(service=True) as conn:
            scope = (world, buyer, key, digest(intent))
            self.assertIsNone(rpc(conn, LOOKUP, scope))
            self.assertEqual(rpc(conn, LEGACY_COMMIT, tuple(bootstrap))["revision"], 1)
            self.assertEqual(rpc(conn, COMMAND_COMMIT, fill),
                             {"ok": True, "idempotent": False, "revision": 2, "sequence": 3})
            backend = conn.info.backend_pid

        with self.connect(service=True) as conn:
            later = settlement("settlement.fixture.supply.later", later_state, 2, [later_event])
            self.assertEqual(rpc(conn, LEGACY_COMMIT, later),
                             {"ok": True, "idempotent": False, "revision": 3, "sequence": 4})

        with self.connect(service=True) as conn:
            self.assertNotEqual(conn.info.backend_pid, backend)
            original = {"ok": True, "idempotent": True, "revision": 2, "sequence": 3, "outcome": outcome}
            self.assertEqual(rpc(conn, LOOKUP, scope), original)
            self.assertEqual(rpc(conn, COMMAND_COMMIT, fill), original)
            with self.assertRaisesRegex(psycopg.Error, "IDEMPOTENCY_CONFLICT"):
                rpc(conn, LOOKUP, (*scope[:-1], digest(intent + "-changed")))

        with self.connect() as conn:
            self.assertEqual(conn.execute(
                "SELECT revision, sequence, state_json FROM noema_world_heads WHERE world_id=%s", (world,),
            ).fetchone(), (3, 4, later_state))
            self.assertEqual(conn.execute(
                "SELECT outcome FROM noema_command_settlements WHERE world_id=%s", (world,),
            ).fetchall(), [(outcome,)])
            self.assertEqual(conn.execute(
                "SELECT event_type, payload FROM noema_settled_events WHERE world_id=%s "
                "AND sequence BETWEEN 1 AND 3 ORDER BY sequence", (world,),
            ).fetchall(), [(e["event_type"], e["payload"]) for e in purchase_events])
            self.assertEqual(conn.execute(
                "SELECT count(*) FROM noema_settled_events WHERE world_id=%s", (world,),
            ).fetchone(), (5,))
            self.assertEqual(conn.execute(
                "SELECT count(*) FROM noema_canonical_settlements WHERE world_id=%s", (world,),
            ).fetchone(), (3,))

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

    def checkpoint_rows(self, world):
        with self.connect() as conn:
            return [r[0] for r in conn.execute(
                "SELECT revision FROM noema_world_checkpoints WHERE world_id=%s ORDER BY revision", (world,)).fetchall()]

    def commit_chain(self, conn, world, count, is_checkpoint=None, start_rev=0, previous=None, delta_patch=None):
        for rev in range(start_rev, start_rev + count):
            legacy = commit_args(world, rev, rev, previous=previous)
            ack = rpc(conn, COMMAND_COMMIT, checkpoint_args(
                command_args(legacy, f"{world}-key-{rev}"), is_checkpoint,
                delta_patch if is_checkpoint is False else None))
            self.assertEqual(ack["revision"], rev + 1)
            previous = legacy[9]
        return previous

    def test_default_full_snapshot_path_writes_no_checkpoint_rows(self):
        world = "checkpoint-default"
        with self.connect(service=True) as conn:
            self.commit_chain(conn, world, 10)
            restored = rpc(conn, "noema_get_checkpoint_and_deltas", (world,))
        self.assertEqual(self.checkpoint_rows(world), [])
        self.assertEqual(restored["checkpoint_source"], "head")
        self.assertEqual(restored["checkpoint_revision"], 10)
        self.assertEqual(restored["head_revision"], 10)
        self.assertEqual(restored["checkpoint_state_json"]["sequence"], 9)
        self.assertEqual(restored["deltas"], [])

    def test_explicit_checkpoints_are_retained_and_bounded(self):
        world = "checkpoint-retention"
        with self.connect(service=True) as conn:
            self.commit_chain(conn, world, 6, is_checkpoint=True)
            restored = rpc(conn, "noema_get_checkpoint_and_deltas", (world,))
            self.assertEqual(rpc(conn, "noema_prune_world_checkpoints", (world, 1)), 2)
        self.assertEqual(self.checkpoint_rows(world), [6])
        self.assertEqual(restored["checkpoint_source"], "checkpoint")
        self.assertEqual(restored["checkpoint_revision"], 6)
        self.assertEqual(restored["deltas"], [])

    def test_retention_keeps_newest_three_rows(self):
        world = "checkpoint-retention-3"
        with self.connect(service=True) as conn:
            self.commit_chain(conn, world, 5, is_checkpoint=True)
        self.assertEqual(self.checkpoint_rows(world), [3, 4, 5])

    def test_pre_checkpoint_world_returns_every_delta_after_head_snapshot(self):
        world = "pre-checkpoint"
        self.assertEqual(self.checkpoint_rows(world), [])
        with self.connect() as conn:
            previous = conn.execute(
                "SELECT ledger_head_digest FROM noema_world_heads WHERE world_id=%s", (world,)).fetchone()[0]
        with self.connect(service=True) as conn:
            self.commit_chain(conn, world, 2, is_checkpoint=False, start_rev=1, previous=previous,
                              delta_patch={"ops": [{"op": "replace", "path": "/candidate", "value": "move"}]})
            restored = rpc(conn, "noema_get_checkpoint_and_deltas", (world,))
        self.assertEqual(restored["checkpoint_source"], "head")
        self.assertEqual(restored["head_revision"], 3)
        self.assertEqual(restored["checkpoint_revision"], 1)
        self.assertEqual(restored["checkpoint_state_json"]["sequence"], 0)
        self.assertEqual([d["revision"] for d in restored["deltas"]], [2, 3])
        self.assertTrue(all(d["delta_patch"] for d in restored["deltas"]))

    def test_reader_refuses_a_delta_range_with_a_missing_patch(self):
        world = "checkpoint-gap"
        with self.connect(service=True) as conn:
            previous = self.commit_chain(conn, world, 1)
            self.commit_chain(conn, world, 1, is_checkpoint=False, start_rev=1, previous=previous)
            with self.assertRaisesRegex(psycopg.Error, "CHECKPOINT_DELTA_GAP"):
                rpc(conn, "noema_get_checkpoint_and_deltas", (world,))

    def test_checkpoint_gate_migration_is_idempotent(self):
        for suffix in ("*_noema_checkpoint_gate_retention.sql", "*_noema_wave3_hygiene_and_peer_binding.sql"):
            migration = next((Path(__file__).resolve().parents[1] / "migrations").glob(suffix))
            with self.connect() as conn:
                with conn.transaction():
                    conn.execute(migration.read_text())
        with self.connect(service=True) as conn:
            self.assertEqual(rpc(conn, "noema_get_checkpoint_and_deltas", ("no-such-world",)), None)

    def test_peer_receipts_binding_rejects_mismatched_peer_set_and_drops_duplicate_indexes(self):
        world = "peer-binding"
        legacy = commit_args(world, 0, 0)
        cmd = command_args(legacy, "primary-key", actor="player.primary")
        peer_a = {
            "actor_id": "player.alpha",
            "idempotency_key": "k.alpha",
            "intent_digest": digest("MOVE:east"),
            "outcome": {"ok": True, "request_id": "req.alpha"},
        }
        peer_b = {
            "actor_id": "player.beta",
            "idempotency_key": "k.beta",
            "intent_digest": digest("MOVE:west"),
            "outcome": {"ok": True, "request_id": "req.beta"},
        }
        peer_c = {
            "actor_id": "player.gamma",
            "idempotency_key": "k.gamma",
            "intent_digest": digest("WAIT"),
            "outcome": {"ok": True, "request_id": "req.gamma"},
        }
        with self.connect(service=True) as conn:
            first = rpc(conn, COMMAND_COMMIT, (*cmd, False, None, None, Jsonb([peer_b, peer_a])))
            self.assertEqual(first, {"ok": True, "idempotent": False, "revision": 1, "sequence": 0})
            # Same peer set in permuted order replays cleanly with exact stored outcome.
            replayed = rpc(conn, COMMAND_COMMIT, (*cmd, False, None, None, Jsonb([peer_a, peer_b])))
            self.assertEqual(replayed, {**first, "idempotent": True, "outcome": cmd[-2].obj})
            # Retrying the same settlement with a mutated or empty peer set is rejected.
            with self.assertRaisesRegex(psycopg.Error, "IDEMPOTENCY_CONFLICT"):
                rpc(conn, COMMAND_COMMIT, (*cmd, False, None, None, Jsonb([peer_a, peer_c])))
            with self.assertRaisesRegex(psycopg.Error, "IDEMPOTENCY_CONFLICT"):
                rpc(conn, COMMAND_COMMIT, (*cmd, False, None, None, Jsonb([])))
        with self.connect() as conn:
            self.assertIsNone(conn.execute("SELECT to_regclass('public.noema_canonical_settlements_world_rev_idx')").fetchone()[0])
            self.assertIsNone(conn.execute("SELECT to_regclass('public.noema_world_checkpoints_world_rev_desc_idx')").fetchone()[0])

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



    def test_guarded_purchase_keeps_genesis_fence_under_row_lock(self):
        fixtures = Path(__file__).with_name("guarded_purchase")
        helper = (fixtures / "matrix.sql").read_text()
        world = "test.hosted-canonical.fixture-genesis-contended"
        call = "SELECT pg_temp.purchase(%s, %s, %s)"
        args = (world, "racing-purchase", "fixture.genesis.a")
        with self.connect() as observer, self.connect() as contender, self.connect() as replacer:
            with observer.transaction():
                observer.execute((fixtures / "guarded_purchase.sql").read_text())
                observer.execute(helper)
                observer.execute((fixtures / "prove.sql").read_text())
                observer.execute("SELECT pg_temp.seed_purchase_world(%s)", (world,))
            contender.execute(helper)
            contender.execute("SET ROLE service_role")
            contender.execute("SET statement_timeout = '10s'")
            contender_pid = contender.info.backend_pid
            replacer_pid = replacer.info.backend_pid

            with concurrent.futures.ThreadPoolExecutor(max_workers=1) as executor:
                with replacer.transaction():
                    replacer.execute(
                        "UPDATE public.noema_world_heads SET genesis_id = %s WHERE world_id = %s",
                        ("fixture.genesis.b", world),
                    )
                    pending = executor.submit(contender.execute, call, args)
                    deadline = time.monotonic() + 5
                    while True:
                        blocked_by = observer.execute("SELECT pg_blocking_pids(%s)", (contender_pid,)).fetchone()[0]
                        if replacer_pid in blocked_by:
                            break
                        self.assertFalse(pending.done(), "Guard finished without waiting for the locked head")
                        self.assertLess(time.monotonic(), deadline, "Guard never blocked on the head row")
                        time.sleep(0.02)
                with self.assertRaisesRegex(psycopg.Error, "^STALE_GENESIS"):
                    pending.result(timeout=5)

            head = observer.execute(
                "SELECT genesis_id, revision, sequence, state_json->>'buyer_energy'"
                " FROM public.noema_world_heads WHERE world_id = %s",
                (world,),
            ).fetchone()
            counts = observer.execute(
                "SELECT"
                " (SELECT count(*) FROM public.noema_command_settlements WHERE world_id = %s),"
                " (SELECT count(*) FROM public.noema_canonical_settlements WHERE world_id = %s),"
                " (SELECT count(*) FROM public.noema_settled_events WHERE world_id = %s)",
                (world, world, world),
            ).fetchone()
            self.assertEqual(head, ("fixture.genesis.b", 1, 0, "9"))
            self.assertEqual(counts, (0, 1, 1))
            print("GENESIS_GUARD_CONTENDED_OK")


    def test_guarded_tempo_batch_is_fenced_and_receipts_keep_origin(self):
        fixtures = Path(__file__).with_name("guarded_purchase")
        helper = (fixtures / "matrix.sql").read_text() + (fixtures / "batch_matrix.sql").read_text()
        world = "test.hosted-canonical.fixture-genesis-batch-race"
        with self.connect() as observer, self.connect() as contender, self.connect() as replacer:
            with observer.transaction():
                observer.execute((fixtures / "tempo_batch.sql").read_text())
                observer.execute(helper)
                observer.execute((fixtures / "prove_tempo.sql").read_text())
                observer.execute("SELECT pg_temp.seed_purchase_world(%s)", (world,))
            contender.execute(helper)
            contender.execute("SET ROLE service_role")
            contender.execute("SET statement_timeout = '10s'")

            with concurrent.futures.ThreadPoolExecutor(max_workers=1) as executor:
                with replacer.transaction():
                    replacer.execute(
                        "UPDATE public.noema_world_heads SET genesis_id = %s WHERE world_id = %s",
                        ("fixture.genesis.b", world),
                    )
                    future = executor.submit(contender.execute, "SELECT pg_temp.tempo_batch(%s, 'mixed')", (world,))
                    deadline = time.monotonic() + 5
                    while replacer.info.backend_pid not in observer.execute(
                        "SELECT pg_blocking_pids(%s)", (contender.info.backend_pid,),
                    ).fetchone()[0]:
                        self.assertFalse(future.done(), "Batch completed before waiting on the actual replacement")
                        self.assertLess(time.monotonic(), deadline, "Batch never waited on the world-head row lock")
                        time.sleep(0.02)
                with self.assertRaisesRegex(psycopg.Error, "^STALE_GENESIS"):
                    future.result(timeout=5)
            self.assertEqual(observer.execute(
                "SELECT genesis_id, revision, sequence, state_json->>'buyer_energy'"
                " FROM public.noema_world_heads WHERE world_id = %s", (world,),
            ).fetchone(), ("fixture.genesis.b", 1, 0, "9"))
            self.assertEqual(observer.execute(
                "SELECT"
                " (SELECT count(*) FROM public.noema_settled_events WHERE world_id = %(world)s),"
                " (SELECT count(*) FROM public.noema_canonical_settlements WHERE world_id = %(world)s),"
                " (SELECT count(*) FROM public.noema_command_settlements WHERE world_id = %(world)s),"
                " (SELECT count(*) FROM fixture_tempo.batches WHERE world_id = %(world)s),"
                " (SELECT count(*) FROM fixture_tempo.refusals WHERE world_id = %(world)s)",
                {"world": world},
            ).fetchone(), (1, 1, 0, 0, 0))

        # Another connection recovers the typed refusal from its original origin.
        with self.connect(service=True) as reopened:
            refusal = reopened.execute(
                "SELECT fixture_tempo.lookup_tempo_slot(%s,%s,%s,%s,%s,%s,%s)",
                ("test.hosted-canonical.fixture-genesis-batch-refused", "fixture.genesis.a",
                 "player.refused", "ctrl.refused", "request.refused", "refused", "sha256:" + "2" * 64),
            ).fetchone()[0]
            self.assertEqual(refusal, {"status": "refused", "reason": "NOT_FOUND", "revision": 2, "sequence": 1})
        print("TEMPO_BATCH_FENCED_REFUSALS_OK")


if __name__ == "__main__":
    unittest.main(verbosity=2)
