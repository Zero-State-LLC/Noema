"""Behavioral oracle — claim-bearing PRESERVED / NOT_PRESERVED / INCONCLUSIVE / INVALID."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from noema.world.digest import sha256_digest

ORACLE_RESULTS = ("PRESERVED", "NOT_PRESERVED", "INCONCLUSIVE", "INVALID")
STATIC_SUBSET_ORACLE_MODE = "STATIC_SUBSET_FIXTURE_ONLY"
REPLAY_EVALUATOR_ORACLE_MODE = "REPLAY_EVALUATOR"


class BehavioralOracle:
    """Deterministic oracle over fixture unit sets or a real replay evaluator.

    Per ADR-014, the default set-membership mode (`protected_ids.issubset(retained)`)
    is strictly `oracle_mode = "STATIC_SUBSET_FIXTURE_ONLY"` and MUST NOT be cited
    as empirical simulation replay. Supply `replay_evaluator` (a callable accepting
    the retained unit ID set and returning an `ORACLE_RESULTS` string or a dict
    containing `"result"`) to run real replay evaluation (`oracle_mode = "REPLAY_EVALUATOR"`).
    """

    def __init__(
        self,
        *,
        protected_ids: set[str],
        required_ids: set[str] | None = None,
        replay_evaluator: Callable[[set[str]], str | dict[str, Any]] | None = None,
    ):
        self.protected_ids = set(protected_ids)
        self.required_ids = set(required_ids or protected_ids)
        self.replay_evaluator = replay_evaluator
        self.oracle_mode = (
            REPLAY_EVALUATOR_ORACLE_MODE if replay_evaluator is not None else STATIC_SUBSET_ORACLE_MODE
        )
        self.cache: dict[str, str] = {}
        self.calls = 0
        self.cache_hits = 0
        self.counts = {"preserved": 0, "not_preserved": 0, "inconclusive": 0, "invalid": 0}

    def fixture_digest(self, retained_unit_ids: list[str] | set[str]) -> str:
        return sha256_digest({"retained": sorted(retained_unit_ids), "oracle_mode": self.oracle_mode})

    def evaluate(
        self,
        retained_unit_ids: list[str] | set[str],
        *,
        force: str | None = None,
    ) -> dict[str, Any]:
        retained = set(retained_unit_ids)
        key = self.fixture_digest(retained)
        if key in self.cache and force is None:
            self.cache_hits += 1
            result = self.cache[key]
            return {
                "result": result,
                "fixture_digest": key,
                "cache_hit": True,
                "oracle_mode": self.oracle_mode,
                "empirical_replay": self.replay_evaluator is not None,
            }

        self.calls += 1
        if force is not None:
            result = force
        elif not retained:
            result = "INVALID"
        elif self.replay_evaluator is not None:
            evaluated = self.replay_evaluator(set(retained))
            candidate = evaluated.get("result") if isinstance(evaluated, dict) else evaluated
            result = candidate if candidate in ORACLE_RESULTS else "INVALID"
        elif not self.protected_ids.issubset(retained):
            # Static fixture-only shortcut (never empirical replay)
            result = "NOT_PRESERVED"
        elif not self.required_ids.issubset(retained):
            result = "NOT_PRESERVED"
        else:
            result = "PRESERVED"

        self.cache[key] = result
        bucket = {
            "PRESERVED": "preserved",
            "NOT_PRESERVED": "not_preserved",
            "INCONCLUSIVE": "inconclusive",
            "INVALID": "invalid",
        }[result]
        self.counts[bucket] += 1
        return {
            "result": result,
            "fixture_digest": key,
            "cache_hit": False,
            "authorizes_removal": result == "PRESERVED",
            "oracle_mode": self.oracle_mode,
            "empirical_replay": self.replay_evaluator is not None,
        }

    def summary(self) -> dict[str, int]:
        return {
            "calls": self.calls,
            "preserved": self.counts["preserved"],
            "not_preserved": self.counts["not_preserved"],
            "inconclusive": self.counts["inconclusive"],
            "invalid": self.counts["invalid"],
            "cache_hits": self.cache_hits,
        }
