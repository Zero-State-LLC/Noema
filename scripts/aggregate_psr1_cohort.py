#!/usr/bin/env python3
"""Aggregate Controller run logs into a `psr1_cohort_summary` receipt (#422, ADR-0009)."""

from __future__ import annotations

import argparse
import datetime
import json
from pathlib import Path
from typing import Any


NON_FIRST_PARTY_STYLES = frozenset({"framework-adapter", "custom-http-ws"})
NON_FIRST_PARTY_TIERS = frozenset({"tier-2", "tier-3"})


def _non_empty_str(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    return value.strip()


def _operator_tier(record: dict[str, Any]) -> str:
    return (
        _non_empty_str(record.get("operator_tier"))
        or _non_empty_str(record.get("operator_class"))
    ).lower()


def _integration_style(record: dict[str, Any]) -> str:
    return (
        _non_empty_str(record.get("integration_style"))
        or _non_empty_str(record.get("integration_path"))
    )


def _actions_completed(record: dict[str, Any]) -> int:
    raw = record.get("actions_completed")
    if raw is None:
        raw = record.get("total_actions", 0)
    return int(raw)


def aggregate_cohort(records: list[dict[str, Any]], worker_version_id: str, world_id: str) -> dict[str, Any]:
    controllers: dict[str, dict[str, Any]] = {}
    for record in records:
        if not isinstance(record, dict):
            continue
        cid = _non_empty_str(record.get("controller_id"))
        if cid:
            controllers[cid] = record

    non_first_party = [
        r for r in controllers.values() if _operator_tier(r) in NON_FIRST_PARTY_TIERS
    ]
    non_first_party_styles = sorted(
        {
            style
            for r in non_first_party
            if (style := _integration_style(r)) in NON_FIRST_PARTY_STYLES
        }
    )
    tier3_operator_keys = {
        _non_empty_str(r.get("operator_id")) or cid
        for cid, r in controllers.items()
        if _operator_tier(r) == "tier-3"
    }
    action_counts = [_actions_completed(r) for r in controllers.values()]
    total_actions = sum(action_counts)
    min_actions = min(action_counts, default=0)
    cycles = [int(r["start_cycle"]) for r in controllers.values() if r.get("start_cycle") is not None]
    end_cycles = [int(r["end_cycle"]) for r in controllers.values() if r.get("end_cycle") is not None]
    delta_cycle = (
        (max(end_cycles) - min(cycles))
        if (cycles and end_cycles and max(end_cycles) >= min(cycles))
        else 0
    )
    regressions = sum(int(r.get("protocol_regressions", 0)) for r in controllers.values())

    return {
        "receipt_type": "psr1_cohort_summary",
        "recorded_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "world_id": world_id,
        "worker_version_id": worker_version_id,
        "total_controllers": len(controllers),
        "non_first_party_controllers": len(non_first_party),
        "non_first_party_styles": non_first_party_styles,
        "tier3_operators": len(tier3_operator_keys),
        "delta_cycle": delta_cycle,
        "min_actions_per_player": min_actions,
        "total_actions": total_actions,
        "protocol_regressions": regressions,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Aggregate PSR-1 cohort controller JSON logs.")
    parser.add_argument("input_json", type=Path, help="JSON file containing list of controller run summaries.")
    parser.add_argument("--worker-version-id", required=True)
    parser.add_argument("--world-id", default="world.perihelion-reach-3")
    args = parser.parse_args(argv)
    records = json.loads(args.input_json.read_text(encoding="utf-8"))
    summary = aggregate_cohort(records, args.worker_version_id, args.world_id)
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
